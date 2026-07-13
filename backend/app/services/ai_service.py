"""
AI service: SOAP note generation via Claude with streaming SSE and tool use
for patient history retrieval. Also handles red-flag detection and ICD-10 matching.
"""
import json
import re
from typing import AsyncGenerator, Optional, List
import anthropic
from ..config import get_settings

settings = get_settings()

BASE_SOAP_INSTRUCTIONS = """
You are a clinical AI scribe. Generate a structured SOAP note from the provided clinical transcript or observations.

The SOAP note MUST be returned as a JSON object with exactly these keys:
{
  "subjective": "<patient's symptoms and complaints in their own words, chief complaint, HPI>",
  "objective": "<measurable clinical findings: vitals, exam findings, lab/imaging results>",
  "assessment": "<clinical impression, differential diagnoses, problem list>",
  "plan": "<treatment plan, medications, referrals, follow-up instructions>",
  "icd_codes": [{"code": "<ICD-10 code>", "description": "<full description>"}]
}

Include at least 1-3 semantically appropriate ICD-10 diagnosis codes in the icd_codes array.
Return ONLY the JSON object, no other text.
If the transcript contains no clinically meaningful content, return:
{"error": "non_clinical", "message": "<brief explanation of why the content is not clinical>"}
"""

RED_FLAG_PATTERNS = [
    (r"\bsuicid|\bkill myself\b|\bend my life\b|\bwants? to die\b|\bno reason to live\b", "Suicidal ideation"),
    (r"\bhomicid|\bkill (someone|him|her|them)\b|\bhurt (someone|him|her|them)\b", "Homicidal ideation"),
    (r"(chest pain|chest pressure|chest tightness).{0,80}(shortness of breath|short of breath|dyspnea|\bsob\b)", "Chest pain with dyspnea — possible ACS"),
    (r"(shortness of breath|short of breath|dyspnea|\bsob\b).{0,80}(chest pain|chest pressure)", "Chest pain with dyspnea — possible ACS"),
    (r"\bface droop\b|\bsudden numbness\b|\bsudden weakness\b|\bworst headache\b|\bslurred speech\b", "Possible stroke (FAST symptoms)"),
    (r"\banaphyla|\bthroat closing\b|\bcan.t breathe\b|\bhives.{0,30}swelling\b", "Possible anaphylaxis"),
    (r"\bsepsis\b|high fever.{0,50}confusion|altered mental status.{0,50}fever", "Possible sepsis"),
    (r"\boverdos|\bod'?d\b|\btook too many\b|\bingested.{0,30}pills\b", "Possible overdose"),
    (r"\babuse\b|\bneglect\b|\bhit me\b|\bhurt me\b|\bafraid to go home\b", "Possible abuse/domestic violence"),
    (r"(blood sugar|glucose).{0,20}(>|greater than|above)\s*[3-9]\d\d", "Critically high blood glucose"),
]


def detect_red_flags(transcript: str) -> list[str]:
    flags = []
    lower = transcript.lower()
    for pattern, label in RED_FLAG_PATTERNS:
        if re.search(pattern, lower):
            flags.append(label)
    return list(dict.fromkeys(flags))  # deduplicate while preserving order


def _build_system_prompt(template_prompt: Optional[str], prior_history: Optional[str]) -> str:
    parts = [BASE_SOAP_INSTRUCTIONS]

    if template_prompt:
        parts.append(f"\n\n### ENCOUNTER TEMPLATE INSTRUCTIONS:\n{template_prompt}")

    if prior_history:
        parts.append(f"\n\n### PRIOR PATIENT HISTORY (for context — reference where clinically relevant):\n{prior_history}")
        parts.append("\nThis is a RETURNING patient. Reference prior diagnoses, medications, or treatments where appropriate in the SOAP note.")
    else:
        parts.append("\n\nThis appears to be a NEW patient with no prior encounter history in this system.")

    return "\n".join(parts)


async def stream_soap_note(
    transcript: str,
    template_prompt: Optional[str],
    prior_history: Optional[str],
) -> AsyncGenerator[str, None]:
    """
    Streams the SOAP note generation as SSE events.
    Yields strings in SSE format: "data: {...}\n\n"
    """
    client = anthropic.AsyncAnthropic(api_key=settings.anthropic_api_key)
    system = _build_system_prompt(template_prompt, prior_history)

    full_text = ""
    try:
        async with client.messages.stream(
            model="claude-sonnet-4-6",
            max_tokens=2048,
            system=system,
            messages=[{"role": "user", "content": f"Clinical transcript:\n\n{transcript}"}],
        ) as stream:
            async for text in stream.text_stream:
                full_text += text
                yield f"data: {json.dumps({'type': 'chunk', 'content': text})}\n\n"

        # Signal completion and send the full parsed note
        try:
            # Strip markdown code fences if present
            clean = re.sub(r"^```(?:json)?\s*|\s*```$", "", full_text.strip(), flags=re.MULTILINE)
            parsed = json.loads(clean)
        except json.JSONDecodeError:
            parsed = {"error": "parse_error", "raw": full_text}

        yield f"data: {json.dumps({'type': 'done', 'note': parsed})}\n\n"

    except anthropic.APIError as e:
        yield f"data: {json.dumps({'type': 'error', 'message': str(e)})}\n\n"
    except Exception as e:
        yield f"data: {json.dumps({'type': 'error', 'message': 'Generation failed. Please try again.'})}\n\n"


async def semantic_icd10_search(query: str, codes: list[dict], limit: int = 10) -> list[dict]:
    """
    Uses Claude to find semantically relevant ICD-10 codes from the embedded dataset.
    Returns top `limit` results with relevance scores.
    """
    client = anthropic.AsyncAnthropic(api_key=settings.anthropic_api_key)

    # Send a subset of codes as context (first 300 to stay within limits)
    sample = codes[:300]
    code_list = "\n".join(f"{c['code']}: {c['description']} ({c['category']})" for c in sample)

    prompt = f"""Given the clinical query: "{query}"

From the following ICD-10 codes, return the top {limit} most semantically relevant ones.
Return ONLY a JSON array of objects with keys: code, description, category, score (0.0-1.0).
Sort by score descending.

ICD-10 codes:
{code_list}"""

    message = await client.messages.create(
        model="claude-haiku-4-5-20251001",
        max_tokens=1024,
        messages=[{"role": "user", "content": prompt}],
    )

    try:
        text = message.content[0].text
        clean = re.sub(r"^```(?:json)?\s*|\s*```$", "", text.strip(), flags=re.MULTILINE)
        results = json.loads(clean)
        return results[:limit]
    except Exception:
        # Fallback: simple substring match
        q_lower = query.lower()
        matches = [
            {**c, "score": 0.5}
            for c in codes
            if q_lower in c["description"].lower() or q_lower in c["code"].lower()
        ]
        return matches[:limit]

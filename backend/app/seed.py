"""
Seed the database with demo accounts, templates, and ICD-10 codes.
Run once after creating tables: python -m app.seed
"""
import asyncio
import json
from pathlib import Path
from passlib.context import CryptContext
from sqlalchemy import select, text
from .database import AsyncSessionLocal, engine, Base
from .models import User, NoteTemplate, ICD10Code

pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

PROVIDERS = [
    {"email": "dr.chen@clinic.com", "password": "Provider1!", "full_name": "Dr. Sarah Chen", "specialty": "Internal Medicine"},
    {"email": "dr.patel@clinic.com", "password": "Provider2!", "full_name": "Dr. Raj Patel", "specialty": "Family Medicine"},
    {"email": "dr.okonkwo@clinic.com", "password": "Provider3!", "full_name": "Dr. Adaeze Okonkwo", "specialty": "Orthopedics"},
]

ADMIN = {"email": "admin@clinic.com", "password": "Admin1!", "full_name": "System Administrator"}

TEMPLATES = [
    {
        "name": "New Patient Evaluation",
        "encounter_type": "new_patient",
        "system_prompt": (
            "This is a NEW PATIENT EVALUATION encounter. Ensure the SOAP note is comprehensive:\n"
            "- Subjective: Full chief complaint, HPI, complete review of systems, past medical history, surgical history, family history, social history, medications, allergies\n"
            "- Objective: Complete physical exam findings by system, vital signs, relevant labs/imaging\n"
            "- Assessment: Thorough problem list with differential diagnoses ranked by likelihood\n"
            "- Plan: Initial workup, referrals, patient education, follow-up timeline\n"
            "Use formal clinical language appropriate for a new patient chart."
        ),
    },
    {
        "name": "Follow-Up Visit",
        "encounter_type": "follow_up",
        "system_prompt": (
            "This is a FOLLOW-UP VISIT. Focus on:\n"
            "- Subjective: Changes since last visit, symptom progression, medication tolerability\n"
            "- Objective: Interval changes in exam, relevant updated labs or vitals\n"
            "- Assessment: Response to treatment, updated problem status\n"
            "- Plan: Medication adjustments, next steps, follow-up interval\n"
            "Reference prior diagnoses and treatments where relevant. Be concise."
        ),
    },
    {
        "name": "Orthopedic Consultation",
        "encounter_type": "ortho_consult",
        "system_prompt": (
            "This is an ORTHOPEDIC CONSULTATION. Emphasize:\n"
            "- Subjective: Pain location, character (sharp/dull/aching), severity (0-10), onset, aggravating/relieving factors, functional limitations, prior treatments\n"
            "- Objective: Musculoskeletal exam — ROM, strength testing, special tests (Lachman, McMurray, FABER, etc.), neurovascular status, gait\n"
            "- Assessment: Specific musculoskeletal diagnosis with laterality; use precise anatomical terminology\n"
            "- Plan: Conservative vs surgical options, PT referral, imaging, injections, surgical planning if indicated\n"
            "Include relevant ICD-10 musculoskeletal codes."
        ),
    },
    {
        "name": "Urgent Care Visit",
        "encounter_type": "urgent_care",
        "system_prompt": (
            "This is an URGENT CARE encounter. Prioritize:\n"
            "- Subjective: Acute chief complaint, rapid HPI focusing on onset and severity\n"
            "- Objective: Focused physical exam relevant to chief complaint, vital signs\n"
            "- Assessment: Primary diagnosis with urgency level; note any red flags\n"
            "- Plan: Immediate interventions, prescriptions, return precautions, ED referral criteria\n"
            "Be efficient and clinically precise. Note any critical values."
        ),
    },
    {
        "name": "Mental Health Evaluation",
        "encounter_type": "mental_health",
        "system_prompt": (
            "This is a MENTAL HEALTH EVALUATION. Include:\n"
            "- Subjective: Presenting psychiatric symptoms, mood, sleep, appetite, concentration, SI/HI screening, substance use, psychosocial stressors\n"
            "- Objective: Mental status exam (appearance, behavior, speech, mood/affect, thought process, thought content, insight, judgment, cognition)\n"
            "- Assessment: DSM-5 aligned diagnoses; note severity and functional impairment\n"
            "- Plan: Medication management, therapy referral, safety planning if indicated, follow-up\n"
            "Use appropriate F-code ICD-10 diagnoses. Document SI/HI explicitly."
        ),
    },
]


async def seed():
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    async with AsyncSessionLocal() as db:
        # Create admin
        result = await db.execute(select(User).where(User.email == ADMIN["email"]))
        if not result.scalar_one_or_none():
            db.add(User(
                email=ADMIN["email"],
                password_hash=pwd_context.hash(ADMIN["password"]),
                role="admin",
                full_name=ADMIN["full_name"],
            ))
            print(f"Created admin: {ADMIN['email']}")

        # Create providers
        admin_result = await db.execute(select(User).where(User.email == ADMIN["email"]))
        admin = admin_result.scalar_one_or_none()

        for p in PROVIDERS:
            result = await db.execute(select(User).where(User.email == p["email"]))
            if not result.scalar_one_or_none():
                db.add(User(
                    email=p["email"],
                    password_hash=pwd_context.hash(p["password"]),
                    role="provider",
                    full_name=p["full_name"],
                    specialty=p["specialty"],
                ))
                print(f"Created provider: {p['email']}")

        await db.flush()

        # Re-fetch admin for template creation
        admin_result = await db.execute(select(User).where(User.email == ADMIN["email"]))
        admin = admin_result.scalar_one()

        # Create templates
        for t in TEMPLATES:
            result = await db.execute(select(NoteTemplate).where(NoteTemplate.name == t["name"]))
            if not result.scalar_one_or_none():
                db.add(NoteTemplate(
                    name=t["name"],
                    encounter_type=t["encounter_type"],
                    system_prompt=t["system_prompt"],
                    created_by=admin.id,
                ))
                print(f"Created template: {t['name']}")

        # Seed ICD-10 codes
        result = await db.execute(select(ICD10Code).limit(1))
        if not result.scalar_one_or_none():
            data_path = Path(__file__).parent / "data" / "icd10_codes.json"
            with open(data_path) as f:
                codes = json.load(f)
            for c in codes:
                db.add(ICD10Code(code=c["code"], description=c["description"], category=c["category"]))
            print(f"Seeded {len(codes)} ICD-10 codes")

        await db.commit()
        print("Seed complete.")


if __name__ == "__main__":
    asyncio.run(seed())

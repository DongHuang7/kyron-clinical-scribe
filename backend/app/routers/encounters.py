from __future__ import annotations
from typing import Optional, List
import json
from datetime import date
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func
from sqlalchemy.orm import selectinload
from ..database import get_db
from ..dependencies import require_provider
from ..models import User, Patient, Encounter, NoteVersion, NoteTemplate, AuditLog
from ..schemas import (
    EncounterCreate, EncounterDraftUpdate, GenerateRequest,
    NoteSaveRequest, EncounterOut, NoteVersionOut
)
from ..services.ai_service import stream_soap_note, detect_red_flags

router = APIRouter(prefix="/encounters", tags=["encounters"])


async def _get_or_create_patient(db: AsyncSession, first_name: str, last_name: str, dob: date) -> Patient:
    result = await db.execute(
        select(Patient).where(
            func.lower(Patient.first_name) == first_name.lower(),
            func.lower(Patient.last_name) == last_name.lower(),
            Patient.date_of_birth == dob,
        )
    )
    patient = result.scalar_one_or_none()
    if not patient:
        patient = Patient(first_name=first_name, last_name=last_name, date_of_birth=dob)
        db.add(patient)
        await db.flush()
    return patient


async def _get_prior_history(db: AsyncSession, patient_id: str, exclude_encounter_id: Optional[str] = None) -> Optional[str]:
    """Fetch the most recent saved note(s) for the patient to inject as context."""
    q = (
        select(NoteVersion)
        .join(Encounter, NoteVersion.encounter_id == Encounter.id)
        .where(Encounter.patient_id == patient_id, Encounter.status == "saved")
        .order_by(NoteVersion.created_at.desc())
        .limit(3)
    )
    if exclude_encounter_id:
        q = q.where(Encounter.id != exclude_encounter_id)
    result = await db.execute(q)
    versions = result.scalars().all()
    if not versions:
        return None
    parts = []
    for v in versions:
        note = v.soap_note
        icd = ", ".join(f"{c['code']} ({c['description']})" for c in (v.icd_codes or []))
        parts.append(
            f"Visit {v.created_at.strftime('%Y-%m-%d')} (v{v.version_number}):\n"
            f"S: {note.get('subjective','')}\n"
            f"O: {note.get('objective','')}\n"
            f"A: {note.get('assessment','')}\n"
            f"P: {note.get('plan','')}\n"
            f"ICD-10: {icd}"
        )
    return "\n\n---\n\n".join(parts)


async def _encounter_out(e: Encounter) -> dict:
    latest = e.note_versions[-1] if e.note_versions else None
    return {
        "id": e.id,
        "provider_id": e.provider_id,
        "patient_id": e.patient_id,
        "template_id": e.template_id,
        "transcript": e.transcript,
        "status": e.status,
        "draft_state": e.draft_state,
        "red_flags": e.red_flags,
        "created_at": e.created_at,
        "updated_at": e.updated_at,
        "patient": e.patient,
        "provider_name": e.provider.full_name if e.provider else None,
        "latest_version": {
            "id": latest.id,
            "encounter_id": latest.encounter_id,
            "version_number": latest.version_number,
            "soap_note": latest.soap_note,
            "icd_codes": latest.icd_codes,
            "saved_by": latest.saved_by,
            "saver_name": latest.saver.full_name if latest.saver else None,
            "created_at": latest.created_at,
        } if latest else None,
    }


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_encounter(
    body: EncounterCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_provider),
):
    patient = await _get_or_create_patient(db, body.patient_first_name, body.patient_last_name, body.patient_dob)

    # Check for existing unsaved draft for same provider+patient
    result = await db.execute(
        select(Encounter).where(
            Encounter.provider_id == current_user.id,
            Encounter.patient_id == patient.id,
            Encounter.status.in_(["draft", "generated"]),
        ).order_by(Encounter.created_at.desc())
    )
    existing = result.scalar_one_or_none()
    if existing:
        # Return the existing draft
        result2 = await db.execute(
            select(Encounter)
            .options(selectinload(Encounter.patient), selectinload(Encounter.provider),
                     selectinload(Encounter.note_versions).selectinload(NoteVersion.saver))
            .where(Encounter.id == existing.id)
        )
        e = result2.scalar_one()
        return await _encounter_out(e)

    encounter = Encounter(
        provider_id=current_user.id,
        patient_id=patient.id,
        template_id=body.template_id,
        status="draft",
    )
    db.add(encounter)
    db.add(AuditLog(user_id=current_user.id, action="create_encounter",
                    resource_type="encounter", resource_id=encounter.id))
    await db.flush()

    result2 = await db.execute(
        select(Encounter)
        .options(selectinload(Encounter.patient), selectinload(Encounter.provider),
                 selectinload(Encounter.note_versions).selectinload(NoteVersion.saver))
        .where(Encounter.id == encounter.id)
    )
    e = result2.scalar_one()
    return await _encounter_out(e)


@router.get("")
async def list_encounters(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_provider),
):
    result = await db.execute(
        select(Encounter)
        .options(selectinload(Encounter.patient), selectinload(Encounter.provider),
                 selectinload(Encounter.note_versions).selectinload(NoteVersion.saver))
        .where(Encounter.provider_id == current_user.id)
        .order_by(Encounter.updated_at.desc())
        .limit(100)
    )
    encounters = result.scalars().all()
    return [await _encounter_out(e) for e in encounters]


@router.get("/{encounter_id}")
async def get_encounter(
    encounter_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_provider),
):
    result = await db.execute(
        select(Encounter)
        .options(selectinload(Encounter.patient), selectinload(Encounter.provider),
                 selectinload(Encounter.note_versions).selectinload(NoteVersion.saver))
        .where(Encounter.id == encounter_id)
    )
    e = result.scalar_one_or_none()
    if not e:
        raise HTTPException(status_code=404, detail="Encounter not found")
    if current_user.role != "admin" and e.provider_id != current_user.id:
        raise HTTPException(status_code=403, detail="Access denied")
    return await _encounter_out(e)


@router.patch("/{encounter_id}/draft")
async def update_draft(
    encounter_id: str,
    body: EncounterDraftUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_provider),
):
    result = await db.execute(select(Encounter).where(Encounter.id == encounter_id))
    e = result.scalar_one_or_none()
    if not e:
        raise HTTPException(status_code=404, detail="Encounter not found")
    if e.provider_id != current_user.id:
        raise HTTPException(status_code=403, detail="Access denied")

    if body.transcript is not None:
        e.transcript = body.transcript
    if body.draft_state is not None:
        e.draft_state = body.draft_state
    if body.template_id is not None:
        e.template_id = body.template_id

    return {"id": e.id, "status": e.status}


@router.post("/{encounter_id}/generate")
async def generate_note(
    encounter_id: str,
    body: GenerateRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_provider),
):
    result = await db.execute(select(Encounter).where(Encounter.id == encounter_id))
    e = result.scalar_one_or_none()
    if not e:
        raise HTTPException(status_code=404, detail="Encounter not found")
    if e.provider_id != current_user.id:
        raise HTTPException(status_code=403, detail="Access denied")

    # Detect red flags before generation
    red_flags = detect_red_flags(body.transcript)
    e.red_flags = red_flags
    e.transcript = body.transcript
    e.status = "generating"

    # Fetch latest template from DB (not from client, so template updates take effect immediately)
    template_id = body.template_id or e.template_id
    template_prompt = None
    if template_id:
        t_result = await db.execute(select(NoteTemplate).where(NoteTemplate.id == template_id, NoteTemplate.is_active == True))
        template = t_result.scalar_one_or_none()
        if template:
            template_prompt = template.system_prompt

    # Fetch prior patient history via backend function (not from frontend prompt)
    prior_history = await _get_prior_history(db, e.patient_id, exclude_encounter_id=encounter_id)

    await db.commit()

    async def event_stream():
        async for chunk in stream_soap_note(body.transcript, template_prompt, prior_history):
            yield chunk
        # Final SSE sentinel
        yield "data: [DONE]\n\n"

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


@router.post("/{encounter_id}/save")
async def save_note(
    encounter_id: str,
    body: NoteSaveRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_provider),
):
    result = await db.execute(
        select(Encounter)
        .options(selectinload(Encounter.note_versions))
        .where(Encounter.id == encounter_id)
    )
    e = result.scalar_one_or_none()
    if not e:
        raise HTTPException(status_code=404, detail="Encounter not found")
    if e.provider_id != current_user.id:
        raise HTTPException(status_code=403, detail="Access denied")

    next_version = len(e.note_versions) + 1
    version = NoteVersion(
        encounter_id=encounter_id,
        version_number=next_version,
        soap_note=body.soap_note.model_dump(),
        icd_codes=[c.model_dump() for c in body.icd_codes],
        saved_by=current_user.id,
    )
    db.add(version)
    e.status = "saved"
    e.draft_state = None  # Clear draft once saved

    db.add(AuditLog(user_id=current_user.id, action="save_note",
                    resource_type="encounter", resource_id=encounter_id,
                    details={"version": next_version}))
    await db.flush()

    return {
        "id": version.id,
        "encounter_id": encounter_id,
        "version_number": version.version_number,
        "created_at": version.created_at,
    }


@router.get("/{encounter_id}/versions")
async def get_versions(
    encounter_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_provider),
):
    result = await db.execute(
        select(Encounter).where(Encounter.id == encounter_id)
    )
    e = result.scalar_one_or_none()
    if not e:
        raise HTTPException(status_code=404, detail="Encounter not found")
    if current_user.role != "admin" and e.provider_id != current_user.id:
        raise HTTPException(status_code=403, detail="Access denied")

    result2 = await db.execute(
        select(NoteVersion)
        .options(selectinload(NoteVersion.saver))
        .where(NoteVersion.encounter_id == encounter_id)
        .order_by(NoteVersion.version_number)
    )
    versions = result2.scalars().all()
    return [
        {
            "id": v.id,
            "encounter_id": v.encounter_id,
            "version_number": v.version_number,
            "soap_note": v.soap_note,
            "icd_codes": v.icd_codes,
            "saved_by": v.saved_by,
            "saver_name": v.saver.full_name if v.saver else None,
            "created_at": v.created_at,
        }
        for v in versions
    ]

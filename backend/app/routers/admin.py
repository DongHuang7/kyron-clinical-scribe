from __future__ import annotations
from typing import Optional, List
from datetime import date
from fastapi import APIRouter, Depends, HTTPException, Query, status
from passlib.context import CryptContext
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, and_, func
from sqlalchemy.orm import selectinload
from ..database import get_db
from ..dependencies import require_admin
from ..models import User, Encounter, NoteVersion, Patient, AuditLog
from ..schemas import ProviderCreate, ProviderUpdate

router = APIRouter(prefix="/admin", tags=["admin"])
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")


@router.get("/providers")
async def list_providers(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    result = await db.execute(
        select(User).where(User.role == "provider").order_by(User.full_name)
    )
    users = result.scalars().all()
    return [
        {
            "id": u.id, "email": u.email, "full_name": u.full_name,
            "specialty": u.specialty, "is_active": u.is_active, "created_at": u.created_at,
        }
        for u in users
    ]


@router.post("/providers", status_code=status.HTTP_201_CREATED)
async def create_provider(
    body: ProviderCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    result = await db.execute(select(User).where(User.email == body.email))
    if result.scalar_one_or_none():
        raise HTTPException(status_code=409, detail="Email already in use")

    user = User(
        email=body.email,
        password_hash=pwd_context.hash(body.password),
        role="provider",
        full_name=body.full_name,
        specialty=body.specialty,
    )
    db.add(user)
    db.add(AuditLog(user_id=current_user.id, action="create_provider",
                    resource_type="user", resource_id=user.id))
    await db.flush()
    return {"id": user.id, "email": user.email, "full_name": user.full_name, "is_active": user.is_active}


@router.patch("/providers/{provider_id}")
async def update_provider(
    provider_id: str,
    body: ProviderUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    result = await db.execute(select(User).where(User.id == provider_id, User.role == "provider"))
    user = result.scalar_one_or_none()
    if not user:
        raise HTTPException(status_code=404, detail="Provider not found")

    if body.is_active is not None:
        user.is_active = body.is_active
    if body.full_name is not None:
        user.full_name = body.full_name
    if body.specialty is not None:
        user.specialty = body.specialty

    action = "deactivate_provider" if body.is_active is False else "update_provider"
    db.add(AuditLog(user_id=current_user.id, action=action,
                    resource_type="user", resource_id=provider_id))

    return {"id": user.id, "email": user.email, "full_name": user.full_name, "is_active": user.is_active}


@router.get("/encounters")
async def list_all_encounters(
    provider_id: Optional[str] = Query(None),
    date_from: Optional[date] = Query(None),
    date_to: Optional[date] = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    filters = []
    if provider_id:
        filters.append(Encounter.provider_id == provider_id)
    if date_from:
        filters.append(func.date(Encounter.created_at) >= date_from)
    if date_to:
        filters.append(func.date(Encounter.created_at) <= date_to)

    result = await db.execute(
        select(Encounter)
        .options(
            selectinload(Encounter.patient),
            selectinload(Encounter.provider),
            selectinload(Encounter.note_versions).selectinload(NoteVersion.saver),
        )
        .where(*filters)
        .order_by(Encounter.created_at.desc())
        .offset(skip)
        .limit(limit)
    )
    encounters = result.scalars().all()

    def _serialize(e: Encounter):
        latest = e.note_versions[-1] if e.note_versions else None
        return {
            "id": e.id,
            "provider_id": e.provider_id,
            "provider_name": e.provider.full_name if e.provider else None,
            "patient_id": e.patient_id,
            "patient_name": f"{e.patient.first_name} {e.patient.last_name}" if e.patient else None,
            "status": e.status,
            "created_at": e.created_at,
            "updated_at": e.updated_at,
            "version_count": len(e.note_versions),
            "latest_version": {
                "version_number": latest.version_number,
                "created_at": latest.created_at,
                "saver_name": latest.saver.full_name if latest.saver else None,
            } if latest else None,
        }

    return [_serialize(e) for e in encounters]


@router.get("/audit-logs")
async def get_audit_logs(
    limit: int = Query(100, le=500),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    result = await db.execute(
        select(AuditLog)
        .options(selectinload(AuditLog.user))
        .order_by(AuditLog.created_at.desc())
        .limit(limit)
    )
    logs = result.scalars().all()
    return [
        {
            "id": l.id,
            "user_id": l.user_id,
            "user_name": l.user.full_name if l.user else None,
            "action": l.action,
            "resource_type": l.resource_type,
            "resource_id": l.resource_id,
            "details": l.details,
            "ip_address": l.ip_address,
            "created_at": l.created_at,
        }
        for l in logs
    ]


@router.get("/stats")
async def get_stats(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    total_providers = await db.scalar(select(func.count()).where(User.role == "provider"))
    active_providers = await db.scalar(select(func.count()).where(User.role == "provider", User.is_active == True))
    total_encounters = await db.scalar(select(func.count(Encounter.id)))
    total_patients = await db.scalar(select(func.count(Patient.id)))
    total_notes = await db.scalar(select(func.count(NoteVersion.id)))
    return {
        "total_providers": total_providers,
        "active_providers": active_providers,
        "total_encounters": total_encounters,
        "total_patients": total_patients,
        "total_note_versions": total_notes,
    }

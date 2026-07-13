from __future__ import annotations
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select
from ..database import get_db
from ..dependencies import require_provider, require_admin
from ..models import User, NoteTemplate, AuditLog
from ..schemas import TemplateCreate, TemplateUpdate

router = APIRouter(prefix="/templates", tags=["templates"])


@router.get("")
async def list_templates(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_provider),
):
    result = await db.execute(
        select(NoteTemplate)
        .where(NoteTemplate.is_active == True)
        .order_by(NoteTemplate.name)
    )
    templates = result.scalars().all()
    return [
        {
            "id": t.id, "name": t.name, "encounter_type": t.encounter_type,
            "system_prompt": t.system_prompt, "is_active": t.is_active,
            "created_by": t.created_by, "created_at": t.created_at, "updated_at": t.updated_at,
        }
        for t in templates
    ]


@router.post("", status_code=status.HTTP_201_CREATED)
async def create_template(
    body: TemplateCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    template = NoteTemplate(
        name=body.name,
        encounter_type=body.encounter_type,
        system_prompt=body.system_prompt,
        created_by=current_user.id,
    )
    db.add(template)
    db.add(AuditLog(user_id=current_user.id, action="create_template",
                    resource_type="template", resource_id=template.id))
    await db.flush()
    return {
        "id": template.id, "name": template.name, "encounter_type": template.encounter_type,
        "system_prompt": template.system_prompt, "is_active": template.is_active,
        "created_by": template.created_by, "created_at": template.created_at, "updated_at": template.updated_at,
    }


@router.patch("/{template_id}")
async def update_template(
    template_id: str,
    body: TemplateUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    result = await db.execute(select(NoteTemplate).where(NoteTemplate.id == template_id))
    template = result.scalar_one_or_none()
    if not template:
        raise HTTPException(status_code=404, detail="Template not found")

    if body.name is not None:
        template.name = body.name
    if body.encounter_type is not None:
        template.encounter_type = body.encounter_type
    if body.system_prompt is not None:
        template.system_prompt = body.system_prompt
    if body.is_active is not None:
        template.is_active = body.is_active

    db.add(AuditLog(user_id=current_user.id, action="update_template",
                    resource_type="template", resource_id=template_id))

    return {
        "id": template.id, "name": template.name, "encounter_type": template.encounter_type,
        "system_prompt": template.system_prompt, "is_active": template.is_active,
        "created_by": template.created_by, "created_at": template.created_at, "updated_at": template.updated_at,
    }


@router.delete("/{template_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_template(
    template_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(require_admin),
):
    result = await db.execute(select(NoteTemplate).where(NoteTemplate.id == template_id))
    template = result.scalar_one_or_none()
    if not template:
        raise HTTPException(status_code=404, detail="Template not found")
    template.is_active = False  # Soft delete
    db.add(AuditLog(user_id=current_user.id, action="delete_template",
                    resource_type="template", resource_id=template_id))

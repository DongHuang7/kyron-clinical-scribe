from __future__ import annotations
from datetime import datetime, date
from typing import Any, Optional, List
from pydantic import BaseModel, EmailStr, field_validator


# ── Auth ──────────────────────────────────────────────────────────────────────

class LoginRequest(BaseModel):
    email: EmailStr
    password: str

class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"

class UserOut(BaseModel):
    id: str
    email: str
    role: str
    full_name: str
    specialty: Optional[str]
    is_active: bool
    created_at: datetime

    model_config = {"from_attributes": True}


# ── Patient ───────────────────────────────────────────────────────────────────

class PatientCreate(BaseModel):
    first_name: str
    last_name: str
    date_of_birth: date

class PatientOut(BaseModel):
    id: str
    first_name: str
    last_name: str
    date_of_birth: date
    created_at: datetime

    model_config = {"from_attributes": True}


# ── Note Templates ────────────────────────────────────────────────────────────

class TemplateCreate(BaseModel):
    name: str
    encounter_type: str
    system_prompt: str

class TemplateUpdate(BaseModel):
    name: Optional[str] = None
    encounter_type: Optional[str] = None
    system_prompt: Optional[str] = None
    is_active: Optional[bool] = None

class TemplateOut(BaseModel):
    id: str
    name: str
    encounter_type: str
    system_prompt: str
    is_active: bool
    created_by: str
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


# ── Encounters ────────────────────────────────────────────────────────────────

class EncounterCreate(BaseModel):
    patient_first_name: str
    patient_last_name: str
    patient_dob: date
    template_id: Optional[str] = None

class EncounterDraftUpdate(BaseModel):
    transcript: Optional[str] = None
    draft_state: Optional[dict] = None
    template_id: Optional[str] = None

class SOAPNote(BaseModel):
    subjective: str
    objective: str
    assessment: str
    plan: str

class ICDCode(BaseModel):
    code: str
    description: str

class GenerateRequest(BaseModel):
    transcript: str
    template_id: Optional[str] = None

class NoteVersionOut(BaseModel):
    id: str
    encounter_id: str
    version_number: int
    soap_note: dict
    icd_codes: list[dict]
    saved_by: str
    saver_name: Optional[str] = None
    created_at: datetime

    model_config = {"from_attributes": True}

class NoteSaveRequest(BaseModel):
    soap_note: SOAPNote
    icd_codes: list[ICDCode] = []

class EncounterOut(BaseModel):
    id: str
    provider_id: str
    patient_id: str
    template_id: Optional[str]
    transcript: Optional[str]
    status: str
    draft_state: Optional[dict]
    red_flags: Optional[list]
    created_at: datetime
    updated_at: datetime
    patient: Optional[PatientOut] = None
    provider_name: Optional[str] = None
    latest_version: Optional[NoteVersionOut] = None

    model_config = {"from_attributes": True}


# ── ICD-10 ────────────────────────────────────────────────────────────────────

class ICD10SearchRequest(BaseModel):
    query: str
    limit: int = 10

    @field_validator("limit")
    @classmethod
    def cap_limit(cls, v: int) -> int:
        return min(v, 20)

class ICD10Result(BaseModel):
    code: str
    description: str
    category: str
    score: Optional[float] = None

    model_config = {"from_attributes": True}


# ── Admin ─────────────────────────────────────────────────────────────────────

class ProviderCreate(BaseModel):
    email: EmailStr
    password: str
    full_name: str
    specialty: Optional[str] = None

class ProviderUpdate(BaseModel):
    is_active: Optional[bool] = None
    full_name: Optional[str] = None
    specialty: Optional[str] = None

class AdminEncounterFilter(BaseModel):
    provider_id: Optional[str] = None
    date_from: Optional[date] = None
    date_to: Optional[date] = None
    skip: int = 0
    limit: int = 50

    @field_validator("limit")
    @classmethod
    def cap_limit(cls, v: int) -> int:
        return min(v, 200)

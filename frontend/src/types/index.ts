export interface User {
  id: string
  email: string
  role: 'provider' | 'admin'
  full_name: string
  specialty: string | null
  is_active: boolean
  created_at: string
}

export interface Patient {
  id: string
  first_name: string
  last_name: string
  date_of_birth: string
  created_at: string
}

export interface SOAPNote {
  subjective: string
  objective: string
  assessment: string
  plan: string
}

export interface ICDCode {
  code: string
  description: string
}

export interface NoteVersion {
  id: string
  encounter_id: string
  version_number: number
  soap_note: SOAPNote
  icd_codes: ICDCode[]
  saved_by: string
  saver_name: string | null
  created_at: string
}

export interface Encounter {
  id: string
  provider_id: string
  patient_id: string
  template_id: string | null
  transcript: string | null
  status: 'draft' | 'generating' | 'generated' | 'saved'
  draft_state: Record<string, unknown> | null
  red_flags: string[] | null
  created_at: string
  updated_at: string
  patient: Patient | null
  provider_name: string | null
  latest_version: NoteVersion | null
}

export interface NoteTemplate {
  id: string
  name: string
  encounter_type: string
  system_prompt: string
  is_active: boolean
  created_by: string
  created_at: string
  updated_at: string
}

export interface ICD10Result {
  code: string
  description: string
  category: string
  score?: number
}

export interface AdminProvider {
  id: string
  email: string
  full_name: string
  specialty: string | null
  is_active: boolean
  created_at: string
}

export interface AdminEncounter {
  id: string
  provider_id: string
  provider_name: string | null
  patient_id: string
  patient_name: string | null
  status: string
  created_at: string
  updated_at: string
  version_count: number
  latest_version: {
    version_number: number
    created_at: string
    saver_name: string | null
  } | null
}

export interface DraftState {
  transcript?: string
  soap_note?: SOAPNote
  icd_codes?: ICDCode[]
  template_id?: string
}

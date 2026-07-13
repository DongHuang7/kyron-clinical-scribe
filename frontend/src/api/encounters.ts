import { api } from './client'
import type { Encounter, NoteVersion, SOAPNote, ICDCode, DraftState } from '../types'

export const encountersApi = {
  create: (data: {
    patient_first_name: string
    patient_last_name: string
    patient_dob: string
    template_id?: string
  }) => api.post<Encounter>('/encounters', data),

  list: () => api.get<Encounter[]>('/encounters'),

  get: (id: string) => api.get<Encounter>(`/encounters/${id}`),

  updateDraft: (id: string, data: { transcript?: string; draft_state?: DraftState; template_id?: string }) =>
    api.patch(`/encounters/${id}/draft`, data),

  save: (id: string, data: { soap_note: SOAPNote; icd_codes: ICDCode[] }) =>
    api.post(`/encounters/${id}/save`, data),

  getVersions: (id: string) => api.get<NoteVersion[]>(`/encounters/${id}/versions`),
}

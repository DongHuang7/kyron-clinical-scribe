import { api } from './client'
import type { NoteTemplate } from '../types'

export const templatesApi = {
  list: () => api.get<NoteTemplate[]>('/templates'),

  create: (data: { name: string; encounter_type: string; system_prompt: string }) =>
    api.post<NoteTemplate>('/templates', data),

  update: (id: string, data: Partial<{ name: string; encounter_type: string; system_prompt: string; is_active: boolean }>) =>
    api.patch<NoteTemplate>(`/templates/${id}`, data),

  delete: (id: string) => api.delete(`/templates/${id}`),
}

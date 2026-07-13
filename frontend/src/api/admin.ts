import { api } from './client'
import type { AdminProvider, AdminEncounter } from '../types'

export const adminApi = {
  getProviders: () => api.get<AdminProvider[]>('/admin/providers'),

  createProvider: (data: { email: string; password: string; full_name: string; specialty?: string }) =>
    api.post<AdminProvider>('/admin/providers', data),

  updateProvider: (id: string, data: { is_active?: boolean; full_name?: string; specialty?: string }) =>
    api.patch<AdminProvider>(`/admin/providers/${id}`, data),

  getEncounters: (params?: {
    provider_id?: string
    date_from?: string
    date_to?: string
    skip?: number
    limit?: number
  }) => api.get<AdminEncounter[]>('/admin/encounters', { params }),

  getStats: () =>
    api.get<{
      total_providers: number
      active_providers: number
      total_encounters: number
      total_patients: number
      total_note_versions: number
    }>('/admin/stats'),

  getAuditLogs: (limit?: number) =>
    api.get('/admin/audit-logs', { params: { limit } }),

  searchICD10: (query: string, limit = 10) =>
    api.post('/icd10/search', { query, limit }),
}

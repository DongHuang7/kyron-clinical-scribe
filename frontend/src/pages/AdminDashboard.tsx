import { useState, useEffect } from 'react'
import { format } from 'date-fns'
import {
  Users, FileText, BarChart3, Settings, Plus, Loader2,
  CheckCircle2, XCircle, AlertCircle, Edit2, Save, X, Trash2
} from 'lucide-react'
import { adminApi } from '../api/admin'
import { templatesApi } from '../api/templates'
import type { AdminProvider, AdminEncounter, NoteTemplate } from '../types'

type Tab = 'encounters' | 'providers' | 'templates' | 'stats'

export function AdminDashboard() {
  const [tab, setTab] = useState<Tab>('encounters')
  const [providers, setProviders] = useState<AdminProvider[]>([])
  const [encounters, setEncounters] = useState<AdminEncounter[]>([])
  const [templates, setTemplates] = useState<NoteTemplate[]>([])
  const [stats, setStats] = useState<any>(null)
  const [loading, setLoading] = useState(false)
  const [filterProvider, setFilterProvider] = useState('')
  const [filterDateFrom, setFilterDateFrom] = useState('')
  const [filterDateTo, setFilterDateTo] = useState('')
  const [showAddProvider, setShowAddProvider] = useState(false)
  const [showAddTemplate, setShowAddTemplate] = useState(false)
  const [error, setError] = useState('')

  // New provider form
  const [newProvider, setNewProvider] = useState({ email: '', password: '', full_name: '', specialty: '' })
  // New/edit template form
  const [editTemplate, setEditTemplate] = useState<NoteTemplate | null>(null)
  const [newTemplate, setNewTemplate] = useState({ name: '', encounter_type: '', system_prompt: '' })

  useEffect(() => {
    loadTab(tab)
  }, [tab])

  const loadTab = async (t: Tab) => {
    setLoading(true)
    setError('')
    try {
      if (t === 'providers') {
        const [p, enc] = await Promise.all([adminApi.getProviders(), adminApi.getEncounters()])
        setProviders(p.data)
        setEncounters(enc.data)
      } else if (t === 'encounters') {
        const res = await adminApi.getEncounters({
          provider_id: filterProvider || undefined,
          date_from: filterDateFrom || undefined,
          date_to: filterDateTo || undefined,
          limit: 100,
        })
        setEncounters(res.data)
        const pRes = await adminApi.getProviders()
        setProviders(pRes.data)
      } else if (t === 'templates') {
        const [tmpl, pRes] = await Promise.all([templatesApi.list(), adminApi.getProviders()])
        setTemplates(tmpl.data)
        setProviders(pRes.data)
      } else if (t === 'stats') {
        const s = await adminApi.getStats()
        setStats(s.data)
      }
    } catch {
      setError('Failed to load data')
    } finally {
      setLoading(false)
    }
  }

  const handleFilterEncounters = async () => {
    setLoading(true)
    const res = await adminApi.getEncounters({
      provider_id: filterProvider || undefined,
      date_from: filterDateFrom || undefined,
      date_to: filterDateTo || undefined,
      limit: 100,
    })
    setEncounters(res.data)
    setLoading(false)
  }

  const handleToggleProvider = async (p: AdminProvider) => {
    await adminApi.updateProvider(p.id, { is_active: !p.is_active })
    setProviders((prev) => prev.map((pr) => pr.id === p.id ? { ...pr, is_active: !p.is_active } : pr))
  }

  const handleAddProvider = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await adminApi.createProvider(newProvider)
      setShowAddProvider(false)
      setNewProvider({ email: '', password: '', full_name: '', specialty: '' })
      const res = await adminApi.getProviders()
      setProviders(res.data)
    } catch (err: any) {
      setError(err.response?.data?.detail || 'Failed to create provider')
    }
  }

  const handleSaveTemplate = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      if (editTemplate) {
        await templatesApi.update(editTemplate.id, newTemplate)
        setEditTemplate(null)
      } else {
        await templatesApi.create(newTemplate)
        setShowAddTemplate(false)
      }
      setNewTemplate({ name: '', encounter_type: '', system_prompt: '' })
      const res = await templatesApi.list()
      setTemplates(res.data)
    } catch (err: any) {
      setError(err.response?.data?.detail || 'Failed to save template')
    }
  }

  const handleDeleteTemplate = async (id: string) => {
    await templatesApi.delete(id)
    setTemplates((prev) => prev.filter((t) => t.id !== id))
  }

  const startEditTemplate = (t: NoteTemplate) => {
    setEditTemplate(t)
    setNewTemplate({ name: t.name, encounter_type: t.encounter_type, system_prompt: t.system_prompt })
    setShowAddTemplate(false)
  }

  const TABS: { id: Tab; label: string; icon: React.ReactNode }[] = [
    { id: 'encounters', label: 'All Encounters', icon: <FileText size={14} /> },
    { id: 'providers', label: 'Providers', icon: <Users size={14} /> },
    { id: 'templates', label: 'Note Templates', icon: <Settings size={14} /> },
    { id: 'stats', label: 'Statistics', icon: <BarChart3 size={14} /> },
  ]

  return (
    <div className="max-w-screen-xl mx-auto px-4 py-6">
      <div className="mb-5">
        <h1 className="text-base font-semibold text-clinical-900">Admin Dashboard</h1>
        <p className="text-xs text-clinical-500 mt-0.5">System-wide view and management</p>
      </div>

      {/* Tab navigation */}
      <div className="flex gap-1 border-b border-clinical-200 mb-5">
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors ${
              tab === t.id
                ? 'border-accent text-accent'
                : 'border-transparent text-clinical-500 hover:text-clinical-700'
            }`}
          >
            {t.icon} {t.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="flex items-center gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded p-3 mb-4">
          <AlertCircle size={13} /> {error}
        </div>
      )}

      {loading && (
        <div className="flex items-center justify-center h-40">
          <Loader2 size={20} className="animate-spin text-clinical-400" />
        </div>
      )}

      {/* ENCOUNTERS TAB */}
      {tab === 'encounters' && !loading && (
        <div className="space-y-4">
          <div className="flex items-end gap-3 flex-wrap">
            <div>
              <label className="label-text">Provider</label>
              <select value={filterProvider} onChange={(e) => setFilterProvider(e.target.value)} className="input mt-1">
                <option value="">All providers</option>
                {providers.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
              </select>
            </div>
            <div>
              <label className="label-text">From</label>
              <input type="date" value={filterDateFrom} onChange={(e) => setFilterDateFrom(e.target.value)} className="input mt-1" />
            </div>
            <div>
              <label className="label-text">To</label>
              <input type="date" value={filterDateTo} onChange={(e) => setFilterDateTo(e.target.value)} className="input mt-1" />
            </div>
            <button onClick={handleFilterEncounters} className="btn-primary">Filter</button>
          </div>

          <div className="border border-clinical-200 rounded-lg overflow-hidden bg-white">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-clinical-200 bg-clinical-50">
                  {['Patient', 'Provider', 'Status', 'Versions', 'Date'].map((h) => (
                    <th key={h} className="text-left px-4 py-2.5 text-xs font-semibold text-clinical-600 uppercase tracking-wide">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-clinical-100">
                {encounters.map((enc) => (
                  <tr key={enc.id} className="hover:bg-clinical-50">
                    <td className="px-4 py-2.5 text-xs font-medium text-clinical-800">{enc.patient_name || '—'}</td>
                    <td className="px-4 py-2.5 text-xs text-clinical-600">{enc.provider_name || '—'}</td>
                    <td className="px-4 py-2.5">
                      <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${
                        enc.status === 'saved' ? 'bg-green-100 text-success' : 'bg-clinical-100 text-clinical-500'
                      }`}>{enc.status}</span>
                    </td>
                    <td className="px-4 py-2.5 text-xs text-clinical-500">{enc.version_count}</td>
                    <td className="px-4 py-2.5 text-xs text-clinical-500">
                      {format(new Date(enc.created_at), 'MM/dd/yy')}
                    </td>
                  </tr>
                ))}
                {encounters.length === 0 && (
                  <tr><td colSpan={5} className="px-4 py-8 text-center text-xs text-clinical-400">No encounters found</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* PROVIDERS TAB */}
      {tab === 'providers' && !loading && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button onClick={() => setShowAddProvider(!showAddProvider)} className="btn-primary flex items-center gap-1.5">
              <Plus size={13} /> Add Provider
            </button>
          </div>

          {showAddProvider && (
            <div className="bg-white border border-clinical-200 rounded-lg p-4">
              <h3 className="text-sm font-semibold text-clinical-800 mb-3">New Provider Account</h3>
              <form onSubmit={handleAddProvider} className="grid grid-cols-2 gap-3">
                <div><label className="label-text">Full Name</label><input className="input mt-1" value={newProvider.full_name} onChange={(e) => setNewProvider((p) => ({ ...p, full_name: e.target.value }))} required /></div>
                <div><label className="label-text">Email</label><input type="email" className="input mt-1" value={newProvider.email} onChange={(e) => setNewProvider((p) => ({ ...p, email: e.target.value }))} required /></div>
                <div><label className="label-text">Password</label><input type="password" className="input mt-1" value={newProvider.password} onChange={(e) => setNewProvider((p) => ({ ...p, password: e.target.value }))} required /></div>
                <div><label className="label-text">Specialty</label><input className="input mt-1" value={newProvider.specialty} onChange={(e) => setNewProvider((p) => ({ ...p, specialty: e.target.value }))} /></div>
                <div className="col-span-2 flex gap-2">
                  <button type="submit" className="btn-primary">Create Provider</button>
                  <button type="button" onClick={() => setShowAddProvider(false)} className="btn-secondary">Cancel</button>
                </div>
              </form>
            </div>
          )}

          <div className="border border-clinical-200 rounded-lg overflow-hidden bg-white">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-clinical-200 bg-clinical-50">
                  {['Name', 'Email', 'Specialty', 'Status', 'Actions'].map((h) => (
                    <th key={h} className="text-left px-4 py-2.5 text-xs font-semibold text-clinical-600 uppercase tracking-wide">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-clinical-100">
                {providers.map((p) => (
                  <tr key={p.id} className="hover:bg-clinical-50">
                    <td className="px-4 py-2.5 text-xs font-medium text-clinical-800">{p.full_name}</td>
                    <td className="px-4 py-2.5 text-xs text-clinical-600">{p.email}</td>
                    <td className="px-4 py-2.5 text-xs text-clinical-500">{p.specialty || '—'}</td>
                    <td className="px-4 py-2.5">
                      {p.is_active
                        ? <span className="flex items-center gap-1 text-xs text-success"><CheckCircle2 size={12} /> Active</span>
                        : <span className="flex items-center gap-1 text-xs text-clinical-400"><XCircle size={12} /> Inactive</span>}
                    </td>
                    <td className="px-4 py-2.5">
                      <button
                        onClick={() => handleToggleProvider(p)}
                        className={`text-xs ${p.is_active ? 'text-danger hover:text-red-800' : 'text-success hover:text-green-800'}`}
                      >
                        {p.is_active ? 'Deactivate' : 'Reactivate'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TEMPLATES TAB */}
      {tab === 'templates' && !loading && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button onClick={() => { setShowAddTemplate(!showAddTemplate); setEditTemplate(null); setNewTemplate({ name: '', encounter_type: '', system_prompt: '' }) }}
              className="btn-primary flex items-center gap-1.5">
              <Plus size={13} /> New Template
            </button>
          </div>

          {(showAddTemplate || editTemplate) && (
            <div className="bg-white border border-clinical-200 rounded-lg p-4">
              <h3 className="text-sm font-semibold text-clinical-800 mb-3">
                {editTemplate ? 'Edit Template' : 'New Note Template'}
              </h3>
              <form onSubmit={handleSaveTemplate} className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div><label className="label-text">Template Name</label><input className="input mt-1" value={newTemplate.name} onChange={(e) => setNewTemplate((t) => ({ ...t, name: e.target.value }))} required /></div>
                  <div><label className="label-text">Encounter Type</label><input className="input mt-1" placeholder="e.g. follow_up" value={newTemplate.encounter_type} onChange={(e) => setNewTemplate((t) => ({ ...t, encounter_type: e.target.value }))} required /></div>
                </div>
                <div>
                  <label className="label-text">System Prompt (shapes AI output)</label>
                  <textarea className="input mt-1 font-mono text-xs" rows={8} value={newTemplate.system_prompt} onChange={(e) => setNewTemplate((t) => ({ ...t, system_prompt: e.target.value }))} required />
                </div>
                <div className="flex gap-2">
                  <button type="submit" className="btn-primary flex items-center gap-1.5"><Save size={13} /> {editTemplate ? 'Save Changes' : 'Create Template'}</button>
                  <button type="button" onClick={() => { setShowAddTemplate(false); setEditTemplate(null) }} className="btn-secondary">Cancel</button>
                </div>
              </form>
            </div>
          )}

          <div className="space-y-2">
            {templates.map((t) => (
              <div key={t.id} className="bg-white border border-clinical-200 rounded-lg p-4">
                <div className="flex items-start justify-between">
                  <div>
                    <h4 className="text-sm font-semibold text-clinical-800">{t.name}</h4>
                    <p className="text-xs text-clinical-500 mt-0.5">Type: {t.encounter_type} · Updated: {format(new Date(t.updated_at), 'MM/dd/yy HH:mm')}</p>
                    <p className="text-xs text-clinical-600 mt-2 font-mono bg-clinical-50 rounded p-2 max-h-20 overflow-hidden line-clamp-3">
                      {t.system_prompt}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 ml-4 flex-shrink-0">
                    <button onClick={() => startEditTemplate(t)} className="text-accent hover:text-accent-dark">
                      <Edit2 size={14} />
                    </button>
                    <button onClick={() => handleDeleteTemplate(t.id)} className="text-clinical-400 hover:text-danger">
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>
              </div>
            ))}
            {templates.length === 0 && (
              <p className="text-sm text-clinical-400 text-center py-8">No templates. Create one above.</p>
            )}
          </div>
        </div>
      )}

      {/* STATS TAB */}
      {tab === 'stats' && !loading && stats && (
        <div className="grid grid-cols-3 gap-4">
          {[
            { label: 'Total Providers', value: stats.total_providers, sub: `${stats.active_providers} active` },
            { label: 'Total Encounters', value: stats.total_encounters },
            { label: 'Total Patients', value: stats.total_patients },
            { label: 'Note Versions', value: stats.total_note_versions, sub: 'all-time (immutable)' },
          ].map((s) => (
            <div key={s.label} className="bg-white border border-clinical-200 rounded-lg p-4">
              <p className="text-xs font-medium text-clinical-500 uppercase tracking-wide">{s.label}</p>
              <p className="text-2xl font-semibold text-clinical-900 mt-1">{s.value ?? '—'}</p>
              {s.sub && <p className="text-xs text-clinical-400 mt-0.5">{s.sub}</p>}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

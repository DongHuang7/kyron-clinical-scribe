import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { format } from 'date-fns'
import { Plus, FileText, Clock, User, Loader2, AlertCircle } from 'lucide-react'
import { encountersApi } from '../api/encounters'
import type { Encounter } from '../types'

export function ProviderDashboard() {
  const navigate = useNavigate()
  const [encounters, setEncounters] = useState<Encounter[]>([])
  const [loading, setLoading] = useState(true)
  const [showForm, setShowForm] = useState(false)
  const [formError, setFormError] = useState('')
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState({ first_name: '', last_name: '', dob: '' })

  useEffect(() => {
    encountersApi.list()
      .then((res) => {
        setEncounters(res.data)
        setLoading(false)
      })
      .catch(() => {
        // On a 401 the global handler in App.tsx redirects to /login; this just
        // makes sure we don't hang on the spinner for that or any other failure.
        setLoading(false)
      })
  }, [])

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!form.first_name || !form.last_name || !form.dob) {
      setFormError('All patient fields are required')
      return
    }
    setCreating(true)
    setFormError('')
    try {
      const { data } = await encountersApi.create({
        patient_first_name: form.first_name,
        patient_last_name: form.last_name,
        patient_dob: form.dob,
      })
      navigate(`/encounters/${data.id}`)
    } catch (err: any) {
      setFormError(err.response?.data?.detail || 'Failed to create encounter')
      setCreating(false)
    }
  }

  const statusBadge = (status: string) => {
    const map: Record<string, string> = {
      draft: 'bg-clinical-100 text-clinical-500',
      generating: 'bg-blue-100 text-blue-700',
      generated: 'bg-yellow-100 text-yellow-700',
      saved: 'bg-green-100 text-success',
    }
    return map[status] || 'bg-clinical-100 text-clinical-400'
  }

  return (
    <div className="max-w-screen-lg mx-auto px-4 py-6">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-base font-semibold text-clinical-900">My Encounters</h1>
          <p className="text-xs text-clinical-500 mt-0.5">{encounters.length} encounter{encounters.length !== 1 ? 's' : ''}</p>
        </div>
        <button
          onClick={() => setShowForm(!showForm)}
          className="btn-primary flex items-center gap-1.5"
        >
          <Plus size={14} />
          New Encounter
        </button>
      </div>

      {/* New encounter form */}
      {showForm && (
        <div className="bg-white border border-clinical-200 rounded-lg p-4 mb-4">
          <h2 className="text-sm font-semibold text-clinical-800 mb-3">Start New Encounter</h2>
          {formError && (
            <div className="flex items-center gap-2 text-xs text-red-700 bg-red-50 border border-red-200 rounded p-2 mb-3">
              <AlertCircle size={13} /> {formError}
            </div>
          )}
          <form onSubmit={handleCreate} className="grid grid-cols-4 gap-3 items-end">
            <div>
              <label className="label-text">First Name</label>
              <input
                className="input mt-1"
                placeholder="Jane"
                value={form.first_name}
                onChange={(e) => setForm((f) => ({ ...f, first_name: e.target.value }))}
              />
            </div>
            <div>
              <label className="label-text">Last Name</label>
              <input
                className="input mt-1"
                placeholder="Smith"
                value={form.last_name}
                onChange={(e) => setForm((f) => ({ ...f, last_name: e.target.value }))}
              />
            </div>
            <div>
              <label className="label-text">Date of Birth</label>
              <input
                type="date"
                className="input mt-1"
                value={form.dob}
                onChange={(e) => setForm((f) => ({ ...f, dob: e.target.value }))}
              />
            </div>
            <div className="flex gap-2">
              <button type="submit" disabled={creating} className="btn-primary flex items-center gap-1.5">
                {creating ? <Loader2 size={13} className="animate-spin" /> : null}
                {creating ? 'Creating...' : 'Start'}
              </button>
              <button type="button" onClick={() => setShowForm(false)} className="btn-secondary">Cancel</button>
            </div>
          </form>
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center h-40">
          <Loader2 size={20} className="animate-spin text-clinical-400" />
        </div>
      ) : encounters.length === 0 ? (
        <div className="text-center py-16 text-clinical-400">
          <FileText size={32} className="mx-auto mb-3 text-clinical-300" />
          <p className="text-sm">No encounters yet. Start one above.</p>
        </div>
      ) : (
        <div className="border border-clinical-200 rounded-lg overflow-hidden bg-white">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-clinical-200 bg-clinical-50">
                <th className="text-left px-4 py-2.5 text-xs font-semibold text-clinical-600 uppercase tracking-wide">Patient</th>
                <th className="text-left px-4 py-2.5 text-xs font-semibold text-clinical-600 uppercase tracking-wide">DOB</th>
                <th className="text-left px-4 py-2.5 text-xs font-semibold text-clinical-600 uppercase tracking-wide">Status</th>
                <th className="text-left px-4 py-2.5 text-xs font-semibold text-clinical-600 uppercase tracking-wide">Last Updated</th>
                <th className="text-left px-4 py-2.5 text-xs font-semibold text-clinical-600 uppercase tracking-wide">Versions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-clinical-100">
              {encounters.map((enc) => (
                <tr
                  key={enc.id}
                  className="hover:bg-clinical-50 cursor-pointer transition-colors"
                  onClick={() => navigate(`/encounters/${enc.id}`)}
                >
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <User size={13} className="text-clinical-400 flex-shrink-0" />
                      <span className="font-medium text-clinical-800">
                        {enc.patient ? `${enc.patient.first_name} ${enc.patient.last_name}` : '—'}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-clinical-500">
                    {enc.patient ? format(new Date(enc.patient.date_of_birth + 'T00:00:00'), 'MM/dd/yyyy') : '—'}
                  </td>
                  <td className="px-4 py-3">
                    <span className={`inline-block text-xs px-2 py-0.5 rounded font-medium ${statusBadge(enc.status)}`}>
                      {enc.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-clinical-500">
                    <div className="flex items-center gap-1">
                      <Clock size={11} className="text-clinical-300" />
                      {format(new Date(enc.updated_at), 'MM/dd/yy HH:mm')}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-clinical-500">
                    {enc.latest_version ? `v${enc.latest_version.version_number}` : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

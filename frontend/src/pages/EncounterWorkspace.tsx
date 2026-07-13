import { useState, useEffect, useRef, useCallback } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { format } from 'date-fns'
import {
  Zap, Save, Loader2, AlertCircle, CheckCircle2,
  ChevronDown, Clock, X, Plus, Trash2
} from 'lucide-react'
import { encountersApi } from '../api/encounters'
import { templatesApi } from '../api/templates'
import type { Encounter, NoteVersion, SOAPNote, ICDCode, NoteTemplate, DraftState } from '../types'
import { RedFlagBanner } from '../components/encounter/RedFlagBanner'
import { ICD10Search } from '../components/encounter/ICD10Search'
import { VersionHistory } from '../components/encounter/VersionHistory'

const AUTOSAVE_INTERVAL = 5000 // 5s

export function EncounterWorkspace() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()

  const [encounter, setEncounter] = useState<Encounter | null>(null)
  const [versions, setVersions] = useState<NoteVersion[]>([])
  const [templates, setTemplates] = useState<NoteTemplate[]>([])
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('')

  const [transcript, setTranscript] = useState('')
  const [soapNote, setSoapNote] = useState<SOAPNote>({ subjective: '', objective: '', assessment: '', plan: '' })
  const [icdCodes, setIcdCodes] = useState<ICDCode[]>([])
  const [redFlags, setRedFlags] = useState<string[]>([])

  const [generating, setGenerating] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saved' | 'error'>('idle')
  const [streamError, setStreamError] = useState<string | null>(null)
  const [nonClinical, setNonClinical] = useState(false)
  const [showVersions, setShowVersions] = useState(false)
  const [showICD10, setShowICD10] = useState(false)

  const autoSaveRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const streamingRef = useRef(false)

  // Load encounter + templates
  useEffect(() => {
    if (!id) return
    const load = async () => {
      const [encRes, tmplRes] = await Promise.all([
        encountersApi.get(id),
        templatesApi.list(),
      ])
      const enc = encRes.data
      setEncounter(enc)
      setTemplates(tmplRes.data)
      setRedFlags(enc.red_flags || [])

      // Restore draft state (session persistence)
      const draft = enc.draft_state as DraftState | null
      if (draft) {
        if (draft.transcript) setTranscript(draft.transcript)
        if (draft.soap_note) setSoapNote(draft.soap_note)
        if (draft.icd_codes) setIcdCodes(draft.icd_codes)
        if (draft.template_id) setSelectedTemplateId(draft.template_id)
      } else {
        if (enc.transcript) setTranscript(enc.transcript)
        if (enc.template_id) setSelectedTemplateId(enc.template_id)
      }

      // Load saved note if exists
      if (enc.latest_version) {
        setSoapNote(enc.latest_version.soap_note)
        setIcdCodes(enc.latest_version.icd_codes || [])
      }

      if (enc.status === 'saved') {
        const versionsRes = await encountersApi.getVersions(id)
        setVersions(versionsRes.data)
      }
    }
    load()
  }, [id])

  // Auto-save draft to DB
  const scheduleDraftSave = useCallback(() => {
    if (!id || generating) return
    if (autoSaveRef.current) clearTimeout(autoSaveRef.current)
    autoSaveRef.current = setTimeout(async () => {
      const draft: DraftState = { transcript, soap_note: soapNote, icd_codes: icdCodes, template_id: selectedTemplateId }
      await encountersApi.updateDraft(id, { transcript, draft_state: draft, template_id: selectedTemplateId || undefined })
    }, AUTOSAVE_INTERVAL)
  }, [id, transcript, soapNote, icdCodes, selectedTemplateId, generating])

  useEffect(() => {
    scheduleDraftSave()
    return () => { if (autoSaveRef.current) clearTimeout(autoSaveRef.current) }
  }, [scheduleDraftSave])

  // Handle session-expired event — draft is auto-saved, redirect to login
  useEffect(() => {
    const handler = async () => {
      if (id) {
        const draft: DraftState = { transcript, soap_note: soapNote, icd_codes: icdCodes, template_id: selectedTemplateId }
        await encountersApi.updateDraft(id, { transcript, draft_state: draft }).catch(() => {})
      }
      navigate('/login?reason=expired')
    }
    window.addEventListener('session-expired', handler)
    return () => window.removeEventListener('session-expired', handler)
  }, [id, transcript, soapNote, icdCodes, selectedTemplateId, navigate])

  const handleGenerate = async () => {
    if (!id || !transcript.trim()) return
    setGenerating(true)
    setStreamError(null)
    setNonClinical(false)
    setSoapNote({ subjective: '', objective: '', assessment: '', plan: '' })
    setIcdCodes([])
    setRedFlags([])
    streamingRef.current = true

    // Re-fetch the template list fresh right before generating, so an admin's
    // rename/edit/deactivation made after this page loaded is reflected immediately —
    // no page refresh required. The backend also re-reads the template by ID at
    // generation time (never from a client-cached prompt), so this closes the loop
    // on the frontend side: dropdown label + selection validity, not just the prompt.
    let effectiveTemplateId = selectedTemplateId
    try {
      const freshTemplates = await templatesApi.list()
      setTemplates(freshTemplates.data)
      if (effectiveTemplateId && !freshTemplates.data.some((t) => t.id === effectiveTemplateId)) {
        // Selected template was deactivated/deleted since page load — fall back to none
        effectiveTemplateId = ''
        setSelectedTemplateId('')
      }
    } catch {
      // Non-fatal — proceed with the existing template list/selection if the refresh fails
    }

    let buffer = ''
    let fullText = ''

    try {
      const response = await fetch(`/api/encounters/${id}/generate`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transcript, template_id: effectiveTemplateId || null }),
      })

      if (!response.ok) {
        const err = await response.json()
        setStreamError(err.detail || 'Generation failed')
        setGenerating(false)
        return
      }

      const reader = response.body!.getReader()
      const decoder = new TextDecoder()

      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() || ''

        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          const raw = line.slice(6).trim()
          if (raw === '[DONE]') break

          try {
            const event = JSON.parse(raw)
            if (event.type === 'chunk') {
              fullText += event.content
              // Try to parse partial JSON for live preview
              tryUpdateSoapPreview(fullText)
            } else if (event.type === 'done') {
              const note = event.note
              if (note?.error === 'non_clinical') {
                setNonClinical(true)
                setStreamError(note.message || 'Transcript does not contain clinically meaningful content.')
              } else if (note?.error) {
                setStreamError('Failed to parse generated note. Please try again.')
              } else {
                setSoapNote({
                  subjective: note.subjective || '',
                  objective: note.objective || '',
                  assessment: note.assessment || '',
                  plan: note.plan || '',
                })
                setIcdCodes(note.icd_codes || [])
                setRedFlags(note.red_flags || [])
              }
            } else if (event.type === 'error') {
              setStreamError(event.message)
            }
          } catch {}
        }
      }
    } catch (err) {
      setStreamError('Connection error during generation. Please try again.')
    } finally {
      setGenerating(false)
      streamingRef.current = false
      // After generation, re-fetch encounter to get updated red_flags from server
      if (id) {
        encountersApi.get(id).then((res) => {
          setRedFlags(res.data.red_flags || [])
        })
      }
    }
  }

  // Live SOAP preview from partial JSON stream
  function tryUpdateSoapPreview(text: string) {
    try {
      const clean = text.replace(/^```(?:json)?\s*/, '').replace(/\s*```$/, '')
      const partial = JSON.parse(clean)
      setSoapNote({
        subjective: partial.subjective || '',
        objective: partial.objective || '',
        assessment: partial.assessment || '',
        plan: partial.plan || '',
      })
    } catch {}
  }

  const handleSave = async () => {
    if (!id) return
    setSaving(true)
    setSaveStatus('idle')
    try {
      await encountersApi.save(id, { soap_note: soapNote, icd_codes: icdCodes })
      const versionsRes = await encountersApi.getVersions(id)
      setVersions(versionsRes.data)
      setSaveStatus('saved')
      setTimeout(() => setSaveStatus('idle'), 3000)
    } catch {
      setSaveStatus('error')
    } finally {
      setSaving(false)
    }
  }

  const handleRestoreVersion = (version: NoteVersion) => {
    setSoapNote(version.soap_note)
    setIcdCodes(version.icd_codes || [])
    setShowVersions(false)
  }

  if (!encounter) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={20} className="animate-spin text-clinical-400" />
      </div>
    )
  }

  const patient = encounter.patient
  const noteIsEmpty = !soapNote.subjective && !soapNote.objective && !soapNote.assessment && !soapNote.plan

  return (
    <div className="max-w-screen-xl mx-auto px-4 py-4 space-y-4">
      {/* Header */}
      <div className="flex items-start justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-base font-semibold text-clinical-900">
              {patient ? `${patient.first_name} ${patient.last_name}` : 'Patient Encounter'}
            </h1>
            <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${
              encounter.status === 'saved' ? 'bg-green-100 text-success' :
              encounter.status === 'generating' ? 'bg-blue-100 text-accent' :
              'bg-clinical-100 text-clinical-500'
            }`}>
              {encounter.status}
            </span>
          </div>
          {patient && (
            <p className="text-xs text-clinical-500 mt-0.5">
              DOB: {format(new Date(patient.date_of_birth + 'T00:00:00'), 'MM/dd/yyyy')}
              {' · '}
              MRN: {patient.id.slice(0, 8).toUpperCase()}
              {' · '}
              Encounter: {format(new Date(encounter.created_at), 'MM/dd/yyyy')}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2">
          {versions.length > 0 && (
            <button
              onClick={() => setShowVersions(!showVersions)}
              className="btn-secondary flex items-center gap-1.5"
            >
              <Clock size={13} />
              History ({versions.length})
            </button>
          )}
          <button
            onClick={handleSave}
            disabled={saving || noteIsEmpty}
            className="btn-primary flex items-center gap-1.5"
          >
            {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
            {saving ? 'Saving...' : 'Save Note'}
          </button>
          {saveStatus === 'saved' && (
            <span className="flex items-center gap-1 text-xs text-success">
              <CheckCircle2 size={13} /> Saved
            </span>
          )}
          {saveStatus === 'error' && (
            <span className="flex items-center gap-1 text-xs text-danger">
              <AlertCircle size={13} /> Save failed
            </span>
          )}
        </div>
      </div>

      {/* Red flag banner */}
      {redFlags.length > 0 && <RedFlagBanner flags={redFlags} />}

      {/* Version history panel */}
      {showVersions && versions.length > 0 && (
        <div className="bg-white border border-clinical-200 rounded-lg p-4">
          <VersionHistory versions={versions} onRestore={handleRestoreVersion} />
        </div>
      )}

      <div className="grid grid-cols-5 gap-4">
        {/* Left: Transcript + controls */}
        <div className="col-span-2 space-y-3">
          <div>
            <label className="label-text">Encounter Template</label>
            <select
              value={selectedTemplateId}
              onChange={(e) => setSelectedTemplateId(e.target.value)}
              className="input mt-1"
            >
              <option value="">No template (general)</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>{t.name} — {t.encounter_type}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="label-text">Clinical Transcript / Observations</label>
            <textarea
              value={transcript}
              onChange={(e) => setTranscript(e.target.value)}
              placeholder="Paste encounter transcript or type clinical observations..."
              className="input mt-1 font-mono text-xs leading-relaxed resize-none"
              rows={16}
              disabled={generating}
            />
          </div>

          <button
            onClick={handleGenerate}
            disabled={generating || !transcript.trim()}
            className="btn-primary w-full flex items-center justify-center gap-2"
          >
            {generating ? (
              <><Loader2 size={14} className="animate-spin" /> Generating note...</>
            ) : (
              <><Zap size={14} /> Generate SOAP Note</>
            )}
          </button>

          {streamError && (
            <div className={`flex items-start gap-2 p-3 rounded border text-sm ${
              nonClinical
                ? 'bg-amber-50 border-amber-200 text-amber-800'
                : 'bg-red-50 border-red-200 text-red-700'
            }`}>
              <AlertCircle size={14} className="flex-shrink-0 mt-0.5" />
              <div>
                {nonClinical && <p className="font-semibold text-xs mb-0.5">Non-Clinical Content Detected</p>}
                <p className="text-xs">{streamError}</p>
              </div>
            </div>
          )}

          {/* ICD-10 Search */}
          <div className="border-t border-clinical-100 pt-3">
            <button
              onClick={() => setShowICD10(!showICD10)}
              className="flex items-center gap-1.5 text-xs text-clinical-600 hover:text-clinical-800 font-medium"
            >
              <ChevronDown size={13} className={`transition-transform ${showICD10 ? 'rotate-180' : ''}`} />
              ICD-10 Code Search
            </button>
            {showICD10 && (
              <div className="mt-2">
                <ICD10Search
                  onAdd={(code) => setIcdCodes((prev) => [...prev.filter((c) => c.code !== code.code), code])}
                  selectedCodes={icdCodes}
                />
              </div>
            )}
          </div>
        </div>

        {/* Right: SOAP Note editor */}
        <div className="col-span-3 space-y-3">
          {generating && noteIsEmpty && (
            <div className="flex items-center justify-center h-32 bg-white border border-clinical-200 rounded-lg">
              <div className="text-center">
                <Loader2 size={20} className="animate-spin text-accent mx-auto mb-2" />
                <p className="text-xs text-clinical-500">Streaming SOAP note from AI...</p>
              </div>
            </div>
          )}

          {(['subjective', 'objective', 'assessment', 'plan'] as const).map((section) => (
            <SOAPSection
              key={section}
              section={section}
              value={soapNote[section]}
              onChange={(val) => setSoapNote((prev) => ({ ...prev, [section]: val }))}
              streaming={generating}
            />
          ))}

          {/* ICD-10 codes panel */}
          <div className="bg-white border border-clinical-200 rounded-lg p-3">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-clinical-600">
                ICD-10 Diagnoses
              </h3>
              <span className="text-xs text-clinical-400">{icdCodes.length} code{icdCodes.length !== 1 ? 's' : ''}</span>
            </div>
            {icdCodes.length === 0 ? (
              <p className="text-xs text-clinical-400">No codes added. Generate a note or search above.</p>
            ) : (
              <div className="space-y-1.5">
                {icdCodes.map((code) => (
                  <div key={code.code} className="flex items-start gap-2 group">
                    <span className="text-xs font-mono font-semibold text-accent bg-accent/10 px-1.5 py-0.5 rounded flex-shrink-0">
                      {code.code}
                    </span>
                    <span className="text-xs text-clinical-700 flex-1">{code.description}</span>
                    <button
                      onClick={() => setIcdCodes((prev) => prev.filter((c) => c.code !== code.code))}
                      className="text-clinical-300 hover:text-danger opacity-0 group-hover:opacity-100 transition-opacity"
                    >
                      <X size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

const SECTION_META: Record<string, { label: string; placeholder: string }> = {
  subjective: {
    label: 'S — Subjective',
    placeholder: "Patient's chief complaint, history of present illness, symptoms in their own words...",
  },
  objective: {
    label: 'O — Objective',
    placeholder: 'Vital signs, physical exam findings, lab results, imaging findings...',
  },
  assessment: {
    label: 'A — Assessment',
    placeholder: 'Clinical impression, diagnoses, differential diagnoses...',
  },
  plan: {
    label: 'P — Plan',
    placeholder: 'Treatment plan, medications, referrals, follow-up instructions...',
  },
}

function SOAPSection({
  section,
  value,
  onChange,
  streaming,
}: {
  section: string
  value: string
  onChange: (v: string) => void
  streaming: boolean
}) {
  const meta = SECTION_META[section]
  return (
    <div className="bg-white border border-clinical-200 rounded-lg overflow-hidden">
      <div className="px-3 py-2 bg-clinical-50 border-b border-clinical-200">
        <h3 className="text-xs font-semibold text-clinical-700 uppercase tracking-wide">{meta.label}</h3>
      </div>
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={meta.placeholder}
        className="w-full px-3 py-2.5 text-sm text-clinical-800 leading-relaxed resize-none outline-none font-mono"
        rows={5}
        disabled={streaming && !value}
      />
    </div>
  )
}

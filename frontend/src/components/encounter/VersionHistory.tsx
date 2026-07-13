import { useState } from 'react'
import { format } from 'date-fns'
import { ChevronDown, ChevronUp, GitCompare, Clock, User } from 'lucide-react'
import type { NoteVersion } from '../../types'
import { NoteDiff } from './NoteDiff'

interface Props {
  versions: NoteVersion[]
  onRestore?: (version: NoteVersion) => void
}

export function VersionHistory({ versions, onRestore }: Props) {
  const [expanded, setExpanded] = useState<string | null>(null)
  const [compareA, setCompareA] = useState<string | null>(null)
  const [compareB, setCompareB] = useState<string | null>(null)
  const [showDiff, setShowDiff] = useState(false)

  const sortedVersions = [...versions].reverse()

  const vA = versions.find((v) => v.id === compareA)
  const vB = versions.find((v) => v.id === compareB)

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold text-clinical-800">Version History ({versions.length})</h3>
        {versions.length >= 2 && (
          <button
            onClick={() => setShowDiff(!showDiff)}
            className="flex items-center gap-1.5 text-xs text-accent hover:text-accent-dark"
          >
            <GitCompare size={12} />
            {showDiff ? 'Hide diff' : 'Compare versions'}
          </button>
        )}
      </div>

      {showDiff && versions.length >= 2 && (
        <div className="bg-clinical-50 border border-clinical-200 rounded p-3 space-y-3">
          <p className="text-xs text-clinical-500">Select two versions to compare:</p>
          <div className="flex gap-3">
            <div className="flex-1">
              <label className="label-text">From (older)</label>
              <select
                value={compareA || ''}
                onChange={(e) => setCompareA(e.target.value)}
                className="input mt-1"
              >
                <option value="">Select version</option>
                {sortedVersions.map((v) => (
                  <option key={v.id} value={v.id}>v{v.version_number} — {format(new Date(v.created_at), 'MMM d, h:mm a')}</option>
                ))}
              </select>
            </div>
            <div className="flex-1">
              <label className="label-text">To (newer)</label>
              <select
                value={compareB || ''}
                onChange={(e) => setCompareB(e.target.value)}
                className="input mt-1"
              >
                <option value="">Select version</option>
                {sortedVersions.map((v) => (
                  <option key={v.id} value={v.id}>v{v.version_number} — {format(new Date(v.created_at), 'MMM d, h:mm a')}</option>
                ))}
              </select>
            </div>
          </div>
          {vA && vB && vA.id !== vB.id && (
            <div className="mt-2">
              <NoteDiff versionA={vA} versionB={vB} />
            </div>
          )}
        </div>
      )}

      <div className="space-y-1">
        {sortedVersions.map((version) => (
          <div key={version.id} className="border border-clinical-200 rounded bg-white">
            <button
              className="w-full flex items-center justify-between px-3 py-2.5 hover:bg-clinical-50 transition-colors text-left"
              onClick={() => setExpanded(expanded === version.id ? null : version.id)}
            >
              <div className="flex items-center gap-3">
                <span className="text-xs font-mono font-semibold text-accent bg-accent/10 px-1.5 py-0.5 rounded">
                  v{version.version_number}
                </span>
                <div>
                  <div className="flex items-center gap-2 text-xs text-clinical-700">
                    <Clock size={11} className="text-clinical-400" />
                    {format(new Date(version.created_at), 'MMM d, yyyy HH:mm')}
                    {version.saver_name && (
                      <>
                        <User size={11} className="text-clinical-400" />
                        {version.saver_name}
                      </>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {version.icd_codes?.length > 0 && (
                  <span className="text-xs text-clinical-400">
                    {version.icd_codes.length} code{version.icd_codes.length !== 1 ? 's' : ''}
                  </span>
                )}
                {expanded === version.id ? <ChevronUp size={14} className="text-clinical-400" /> : <ChevronDown size={14} className="text-clinical-400" />}
              </div>
            </button>

            {expanded === version.id && (
              <div className="border-t border-clinical-100 p-3 space-y-3">
                {(['subjective', 'objective', 'assessment', 'plan'] as const).map((section) => (
                  <div key={section}>
                    <p className="text-xs font-semibold uppercase tracking-wide text-clinical-500 mb-1">{section}</p>
                    <p className="text-xs text-clinical-800 whitespace-pre-wrap leading-relaxed">
                      {version.soap_note[section] || <span className="text-clinical-300">—</span>}
                    </p>
                  </div>
                ))}
                {version.icd_codes?.length > 0 && (
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-clinical-500 mb-1">ICD-10 Codes</p>
                    <div className="flex flex-wrap gap-1.5">
                      {version.icd_codes.map((c) => (
                        <span key={c.code} className="inline-flex items-center gap-1 text-xs bg-accent/10 text-accent px-2 py-0.5 rounded font-mono">
                          {c.code}
                          <span className="font-sans text-clinical-600 font-normal">— {c.description}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
                {onRestore && (
                  <button
                    onClick={() => onRestore(version)}
                    className="text-xs text-accent hover:text-accent-dark"
                  >
                    Restore this version
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}

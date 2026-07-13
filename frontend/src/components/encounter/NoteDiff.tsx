import { diffWords } from 'diff'
import type { NoteVersion } from '../../types'

interface Props {
  versionA: NoteVersion
  versionB: NoteVersion
}

function DiffSegment({ oldText, newText }: { oldText: string; newText: string }) {
  const changes = diffWords(oldText, newText)
  return (
    <span>
      {changes.map((part, i) => {
        if (part.added) return <mark key={i} className="bg-green-100 text-green-800 rounded-sm px-0.5">{part.value}</mark>
        if (part.removed) return <del key={i} className="bg-red-100 text-red-700 rounded-sm px-0.5 line-through">{part.value}</del>
        return <span key={i}>{part.value}</span>
      })}
    </span>
  )
}

const SECTIONS = [
  { key: 'subjective', label: 'Subjective' },
  { key: 'objective', label: 'Objective' },
  { key: 'assessment', label: 'Assessment' },
  { key: 'plan', label: 'Plan' },
] as const

export function NoteDiff({ versionA, versionB }: Props) {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 text-xs text-clinical-500">
        <span className="flex items-center gap-1"><span className="inline-block w-3 h-3 bg-red-100 border border-red-300 rounded-sm" /> Removed</span>
        <span className="flex items-center gap-1"><span className="inline-block w-3 h-3 bg-green-100 border border-green-300 rounded-sm" /> Added</span>
        <span className="text-clinical-400">Comparing v{versionA.version_number} → v{versionB.version_number}</span>
      </div>
      {SECTIONS.map(({ key, label }) => {
        const a = versionA.soap_note[key] || ''
        const b = versionB.soap_note[key] || ''
        const changed = a !== b
        return (
          <div key={key} className={`rounded border ${changed ? 'border-clinical-200' : 'border-clinical-100'}`}>
            <div className={`px-3 py-1.5 text-xs font-semibold uppercase tracking-wide border-b ${
              changed ? 'bg-clinical-100 border-clinical-200 text-clinical-700' : 'bg-clinical-50 border-clinical-100 text-clinical-400'
            }`}>
              {label} {!changed && <span className="font-normal normal-case tracking-normal">— unchanged</span>}
            </div>
            <div className="p-3 text-sm text-clinical-800 leading-relaxed whitespace-pre-wrap font-mono text-xs">
              {changed ? <DiffSegment oldText={a} newText={b} /> : <span className="text-clinical-500">{a || '—'}</span>}
            </div>
          </div>
        )
      })}
    </div>
  )
}

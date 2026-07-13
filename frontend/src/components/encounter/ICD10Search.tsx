import { useState, useRef, useCallback } from 'react'
import { Search, Plus, Loader2 } from 'lucide-react'
import { api } from '../../api/client'
import type { ICD10Result, ICDCode } from '../../types'

interface Props {
  onAdd: (code: ICDCode) => void
  selectedCodes: ICDCode[]
}

export function ICD10Search({ onAdd, selectedCodes }: Props) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<ICD10Result[]>([])
  const [loading, setLoading] = useState(false)
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const search = useCallback(async (q: string) => {
    if (!q.trim() || q.trim().length < 2) {
      setResults([])
      return
    }
    setLoading(true)
    try {
      const { data } = await api.post<ICD10Result[]>('/icd10/search', { query: q, limit: 8 })
      setResults(data)
    } catch {
      setResults([])
    } finally {
      setLoading(false)
    }
  }, [])

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value
    setQuery(val)
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(() => search(val), 350)
  }

  const selectedSet = new Set(selectedCodes.map((c) => c.code))

  return (
    <div className="space-y-2">
      <label className="label-text">ICD-10 Code Search</label>
      <div className="relative">
        <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-clinical-400" />
        <input
          type="text"
          value={query}
          onChange={handleChange}
          placeholder="Type symptom or condition (e.g. knee pain, hypertension)..."
          className="input pl-8 pr-8"
        />
        {loading && (
          <Loader2 size={14} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-clinical-400 animate-spin" />
        )}
      </div>

      {results.length > 0 && (
        <div className="border border-clinical-200 rounded divide-y divide-clinical-100 bg-white shadow-sm max-h-52 overflow-y-auto">
          {results.map((r) => {
            const added = selectedSet.has(r.code)
            return (
              <div
                key={r.code}
                className="flex items-start gap-3 px-3 py-2 hover:bg-clinical-50 transition-colors"
              >
                <div className="flex-1 min-w-0">
                  <span className="text-xs font-mono font-semibold text-accent">{r.code}</span>
                  <span className="mx-2 text-clinical-300">·</span>
                  <span className="text-xs text-clinical-700">{r.description}</span>
                  <span className="ml-2 text-xs text-clinical-400">({r.category})</span>
                </div>
                <button
                  onClick={() => !added && onAdd({ code: r.code, description: r.description })}
                  disabled={added}
                  className={`flex-shrink-0 flex items-center gap-1 text-xs px-2 py-0.5 rounded transition-colors ${
                    added
                      ? 'text-clinical-400 cursor-default'
                      : 'text-accent hover:bg-accent/10'
                  }`}
                >
                  {added ? 'Added' : <><Plus size={12} /> Add</>}
                </button>
              </div>
            )
          })}
        </div>
      )}

      {query.length >= 2 && !loading && results.length === 0 && (
        <p className="text-xs text-clinical-400 px-1">No matching codes found</p>
      )}
    </div>
  )
}

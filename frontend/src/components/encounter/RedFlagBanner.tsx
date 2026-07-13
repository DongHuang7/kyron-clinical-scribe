import { AlertTriangle, X } from 'lucide-react'
import { useState } from 'react'

export function RedFlagBanner({ flags }: { flags: string[] }) {
  const [dismissed, setDismissed] = useState(false)
  if (!flags.length || dismissed) return null

  return (
    <div className="bg-red-50 border border-red-200 rounded-md p-3 flex gap-3">
      <AlertTriangle size={16} className="text-danger flex-shrink-0 mt-0.5" />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-danger">Clinical Red Flags Detected</p>
        <p className="text-xs text-red-700 mt-0.5 mb-1.5">
          Review the following concerns before generating documentation:
        </p>
        <ul className="space-y-0.5">
          {flags.map((flag) => (
            <li key={flag} className="text-xs text-red-800 font-medium flex items-start gap-1.5">
              <span className="mt-0.5 flex-shrink-0">•</span>
              {flag}
            </li>
          ))}
        </ul>
      </div>
      <button
        onClick={() => setDismissed(true)}
        className="text-red-400 hover:text-red-600 flex-shrink-0"
        title="Dismiss"
      >
        <X size={14} />
      </button>
    </div>
  )
}

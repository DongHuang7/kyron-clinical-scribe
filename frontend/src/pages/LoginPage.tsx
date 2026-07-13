import { useState, useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Activity, AlertCircle } from 'lucide-react'
import { useAuthStore } from '../store/auth'

export function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const { login, loading, user } = useAuthStore()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const sessionExpired = params.get('reason') === 'expired'

  useEffect(() => {
    if (user) navigate(user.role === 'admin' ? '/admin' : '/encounters', { replace: true })
  }, [user, navigate])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    try {
      await login(email, password)
    } catch (err: any) {
      setError(err.response?.data?.detail || 'Invalid credentials')
    }
  }

  return (
    <div className="min-h-screen bg-clinical-900 flex items-center justify-center p-4">
      <div className="w-full max-w-sm">
        <div className="text-center mb-8">
          <div className="inline-flex items-center gap-2.5 text-white mb-3">
            <Activity size={24} className="text-accent-light" />
            <span className="text-xl font-semibold tracking-tight">ClinicalScribe</span>
          </div>
          <p className="text-clinical-400 text-sm">AI Clinical Documentation Platform</p>
        </div>

        <div className="bg-white rounded-lg shadow-xl border border-clinical-200 p-6">
          <h2 className="text-sm font-semibold text-clinical-800 mb-4">Sign in to your account</h2>

          {sessionExpired && (
            <div className="flex items-start gap-2 bg-amber-50 border border-amber-200 rounded p-3 mb-4 text-xs text-amber-800">
              <AlertCircle size={14} className="flex-shrink-0 mt-0.5" />
              <p>Your session expired. Your draft was saved — sign back in to continue.</p>
            </div>
          )}

          {error && (
            <div className="flex items-center gap-2 bg-red-50 border border-red-200 rounded p-3 mb-4 text-xs text-red-700">
              <AlertCircle size={14} />
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="label-text">Email address</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
                className="input mt-1"
                placeholder="provider@clinic.com"
              />
            </div>
            <div>
              <label className="label-text">Password</label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
                className="input mt-1"
                placeholder="••••••••"
              />
            </div>
            <button type="submit" disabled={loading} className="btn-primary w-full">
              {loading ? 'Signing in...' : 'Sign in'}
            </button>
          </form>

          <div className="mt-5 pt-4 border-t border-clinical-100">
            <p className="text-xs text-clinical-400 font-medium mb-2">Demo accounts</p>
            <div className="space-y-1 text-xs text-clinical-500 font-mono">
              <p>admin@clinic.com / Admin1!</p>
              <p>dr.chen@clinic.com / Provider1!</p>
              <p>dr.patel@clinic.com / Provider2!</p>
              <p>dr.okonkwo@clinic.com / Provider3!</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

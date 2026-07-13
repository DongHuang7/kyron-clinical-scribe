import { Navigate } from 'react-router-dom'
import { useAuthStore } from '../../store/auth'

export function ProtectedRoute({
  children,
  requireAdmin = false,
}: {
  children: React.ReactNode
  requireAdmin?: boolean
}) {
  const { user, initialized } = useAuthStore()

  if (!initialized) {
    return (
      <div className="min-h-screen bg-clinical-50 flex items-center justify-center">
        <div className="text-clinical-400 text-sm">Initializing...</div>
      </div>
    )
  }

  if (!user) return <Navigate to="/login" replace />
  if (requireAdmin && user.role !== 'admin') return <Navigate to="/encounters" replace />

  return <>{children}</>
}

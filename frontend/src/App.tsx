import { useEffect } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { useAuthStore } from './store/auth'
import { ProtectedRoute } from './components/shared/ProtectedRoute'
import { Layout } from './components/shared/Layout'
import { LoginPage } from './pages/LoginPage'
import { ProviderDashboard } from './pages/ProviderDashboard'
import { EncounterWorkspace } from './pages/EncounterWorkspace'
import { AdminDashboard } from './pages/AdminDashboard'

export default function App() {
  const { init } = useAuthStore()

  useEffect(() => {
    init()
  }, [init])

  // Global 401 handler: any API call that exhausts refresh (client.ts interceptor)
  // dispatches this event. Clearing `user` here — rather than in each page — makes
  // every ProtectedRoute redirect to /login, so no view (encounters list, admin
  // dashboard, etc.) can get stuck showing stale data behind a dead session.
  useEffect(() => {
    const handleSessionExpired = () => {
      useAuthStore.setState({ user: null, initialized: true })
    }
    window.addEventListener('session-expired', handleSessionExpired)
    return () => window.removeEventListener('session-expired', handleSessionExpired)
  }, [])

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route
          path="/encounters"
          element={
            <ProtectedRoute>
              <Layout>
                <ProviderDashboard />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/encounters/:id"
          element={
            <ProtectedRoute>
              <Layout>
                <EncounterWorkspace />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route
          path="/admin"
          element={
            <ProtectedRoute requireAdmin>
              <Layout>
                <AdminDashboard />
              </Layout>
            </ProtectedRoute>
          }
        />
        <Route path="/" element={<Navigate to="/encounters" replace />} />
        <Route path="*" element={<Navigate to="/encounters" replace />} />
      </Routes>
    </BrowserRouter>
  )
}

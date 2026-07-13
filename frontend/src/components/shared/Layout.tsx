import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuthStore } from '../../store/auth'
import { Activity, LogOut, LayoutDashboard, Shield, ChevronRight } from 'lucide-react'

export function Layout({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuthStore()
  const location = useLocation()
  const navigate = useNavigate()

  const handleLogout = async () => {
    await logout()
    navigate('/login')
  }

  return (
    <div className="min-h-screen bg-clinical-50 flex flex-col">
      {/* Top navigation */}
      <header className="bg-clinical-900 border-b border-clinical-800 flex-shrink-0">
        <div className="max-w-screen-2xl mx-auto px-4 h-12 flex items-center justify-between">
          <div className="flex items-center gap-6">
            <Link to="/" className="flex items-center gap-2 text-white font-semibold tracking-tight">
              <Activity size={18} className="text-accent-light" />
              <span>ClinicalScribe</span>
            </Link>
            <nav className="flex items-center gap-1">
              <NavLink to="/encounters" label="Encounters" icon={<LayoutDashboard size={14} />} current={location.pathname} />
              {user?.role === 'admin' && (
                <NavLink to="/admin" label="Admin" icon={<Shield size={14} />} current={location.pathname} />
              )}
            </nav>
          </div>
          <div className="flex items-center gap-4">
            <div className="text-right">
              <p className="text-white text-sm font-medium leading-none">{user?.full_name}</p>
              <p className="text-clinical-400 text-xs mt-0.5">{user?.specialty || user?.role}</p>
            </div>
            <button
              onClick={handleLogout}
              className="flex items-center gap-1.5 text-clinical-400 hover:text-white text-sm transition-colors"
            >
              <LogOut size={14} />
              Sign out
            </button>
          </div>
        </div>
      </header>

      {/* Page content */}
      <main className="flex-1 overflow-auto">
        {children}
      </main>
    </div>
  )
}

function NavLink({ to, label, icon, current }: { to: string; label: string; icon: React.ReactNode; current: string }) {
  const active = current.startsWith(to)
  return (
    <Link
      to={to}
      className={`flex items-center gap-1.5 px-3 py-1.5 rounded text-sm transition-colors ${
        active
          ? 'bg-clinical-800 text-white'
          : 'text-clinical-400 hover:text-white hover:bg-clinical-800'
      }`}
    >
      {icon}
      {label}
    </Link>
  )
}

import React, { useEffect } from 'react'
import { useRouter } from './hooks/useRouter'
import { useAuth } from '@/lib/auth'
import { AppLayout } from './components/layout/AppLayout'
import { LoginPage } from './pages/LoginPage'
import { PatientRegisterPage } from './pages/PatientRegisterPage'
import { DashboardPage } from './pages/DashboardPage'
import { AgendaPage } from './pages/AgendaPage'
import { PatientDossierPage } from './pages/PatientDossierPage'
import { AiReportPage } from './pages/AiReportPage'
import { DoctorsAdminPage } from './pages/DoctorsAdminPage'
import { PatientAssistantPage } from './pages/PatientAssistantPage'
import { RobotAdminPage } from './pages/RobotAdminPage'

// Page d'accueil de chaque rôle après connexion
const HOME = { ADMIN: '/admin', DOCTOR: '/dashboard', PATIENT: '/assistant' }

// Pages accessibles sans être connecté
const PUBLIC_ROUTES = ['/login', '/register']

// Retourne la page vers laquelle rediriger, ou null si l'accès est autorisé.
function redirectFor(route, role) {
  const isPublic = PUBLIC_ROUTES.includes(route)

  if (!role) return isPublic ? null : '/login' // non connecté
  const home = HOME[role] ?? '/dashboard'

  if (isPublic || route === '/') return home // déjà connecté

  // L'administrateur a UNIQUEMENT accès à la gestion des médecins et du robot guide
  if (role === 'ADMIN') {
    if (route !== '/admin' && route !== '/admin/doctors' && route !== '/admin/robot') {
      return '/admin'
    }
    return null
  }

  // Le patient n'a accès qu'à son assistant (chat IA + rendez-vous) et à son dossier médical
  if (role === 'PATIENT') return route === '/assistant' || route === '/mon-dossier' ? null : '/assistant'
  if (route === '/assistant' || route === '/mon-dossier') return home

  // Le médecin (et autres non-admins) ne peut pas accéder à DoctorsAdminPage
  if (route === '/admin' || route.startsWith('/admin/')) {
    return home
  }

  return null
}

export function App() {
  const { route, navigate } = useRouter()
  const { role } = useAuth()

  const target = redirectFor(route, role)

  useEffect(() => {
    if (target) navigate(target)
  }, [target, navigate])

  // On n'affiche rien pendant la redirection, pour ne jamais montrer une page interdite.
  if (target) return null

  const renderContent = () => {
    switch (route) {
      case '/login':
        return <LoginPage onNavigate={navigate} />
      case '/register':
        return <PatientRegisterPage onNavigate={navigate} />
      case '/admin':
      case '/admin/doctors':
        return <DoctorsAdminPage onNavigate={navigate} />
      case '/admin/robot':
        return <RobotAdminPage onNavigate={navigate} />
      case '/assistant':
        return <PatientAssistantPage onNavigate={navigate} />
      case '/agenda':
        return <AgendaPage onNavigate={navigate} />
      case '/patient':
      case '/patients':
        return <PatientDossierPage onNavigate={navigate} />
      case '/mon-dossier':
        return <PatientDossierPage onNavigate={navigate} mode="patient" />
      case '/ai-report':
      case '/diagnostics':
        return <AiReportPage onNavigate={navigate} />
      case '/dashboard':
      default:
        return role === 'ADMIN' ? (
          <DoctorsAdminPage onNavigate={navigate} />
        ) : (
          <DashboardPage onNavigate={navigate} />
        )
    }
  }

  return (
    <AppLayout currentRoute={route} onNavigate={navigate}>
      {renderContent()}
    </AppLayout>
  )
}

export default App
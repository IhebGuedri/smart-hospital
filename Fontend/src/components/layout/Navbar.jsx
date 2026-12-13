import React, { useEffect, useState } from 'react'
import { Icon } from '../ui/Icon'
import { apiFetch, clearSession } from '@/lib/api'
import { useAuth } from '@/lib/auth'
import { useProfile } from '@/hooks/useProfile'

export function Navbar({ onNavigate, _currentRoute, onToggleMobileSidebar }) {
  const [userMenuOpen, setUserMenuOpen] = useState(false)
  const [notificationCount, setNotificationCount] = useState(0)
  const { role } = useAuth()
  const { profile } = useProfile()

  // Médecin : nombre réel de rapports IA à valider (rafraîchi chaque minute)
  useEffect(() => {
    if (role !== 'DOCTOR') {
      setNotificationCount(0)
      return undefined
    }
    let alive = true
    const load = () =>
      apiFetch('/api/medecins/me/patients')
        .then((list) => {
          if (!alive || !Array.isArray(list)) return
          setNotificationCount(list.reduce((n, p) => n + (p.rapportsEnAttente || 0), 0))
        })
        .catch(() => {})
    load()
    const id = setInterval(load, 60_000)
    return () => {
      alive = false
      clearInterval(id)
    }
  }, [role])

  return (
    <header className="fixed top-0 left-0 right-0 h-16 z-50 bg-surface-container-lowest shadow-[0_1px_8px_rgba(0,0,0,0.04)] border-b border-card-border/50">
      <div className="w-full h-16 px-space-md sm:px-space-lg flex items-center justify-between gap-space-md">
        {/* Left: Mobile hamburger & Brand */}
        <div className="flex items-center gap-space-sm sm:gap-space-md min-w-[200px] sm:min-w-[280px]">
          <button
            type="button"
            className="lg:hidden p-2 text-on-surface-variant hover:text-on-surface hover:bg-surface-container rounded-lg"
            onClick={onToggleMobileSidebar}
            aria-label="Ouvrir le menu"
          >
            <Icon name="menu" size={24} />
          </button>

          <button
            type="button"
            className="flex items-center gap-space-sm text-left focus:outline-none cursor-pointer"
            onClick={() => onNavigate(role === 'ADMIN' ? '/admin' : '/dashboard')}
          >
            <div className="p-1 rounded-lg bg-surface-container-low flex items-center justify-center flex-shrink-0">
              <img
                alt="Logo Hôpital Intelligent"
                className="h-8 w-auto object-contain"
                src="https://lh3.googleusercontent.com/aida-public/AB6AXuDhDl-zOMxD1gLUc2ohXl0dMAjaNnWxfvKkYM411zlRhboVPpsEpiAq_lt5P2NxjqZ1G3fuhP4joZ8-UkYpnh-CB9yIJVkqeoIXIUe70ZbXis9T-RQKRvEdqIexr9pbZb5S_pcgti-LgUDZERc0v6AB_XVTZrRRZBFEjSBvZz5kIhzVtPf8buWwv8qR7nrMiUO-Lk6sBmHCtFn-FQOKqorPeRYlJINlNQfcnwR60SM7LR0IqI3ZUL5B"
              />
            </div>
            <div className="flex flex-col">
              <span className="font-headline-sm text-headline-sm text-on-surface tracking-tight leading-none">
                Hôpital Intelligent
              </span>
              <span className="font-label-sm text-label-sm text-on-surface-variant leading-tight mt-0.5 hidden sm:inline-block">
                Plateforme Médicale Assistée par IA
              </span>
            </div>
          </button>
        </div>

        {/* Center: Search input */}
        <div className="flex-1 max-w-xl mx-2 sm:mx-auto">
          <div className="relative flex items-center w-full">
            <span className="absolute left-3 text-outline pointer-events-none flex items-center">
              <Icon name="search" size={20} />
            </span>
            <input
              className="w-full h-10 pl-10 pr-space-md rounded-lg bg-surface-container-low text-on-surface placeholder:text-outline font-body-md text-body-md focus:outline-none focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary/20 transition-all border border-transparent focus:border-primary/20"
              placeholder={
                role === 'ADMIN'
                  ? 'Rechercher un praticien par nom ou matricule...'
                  : 'Rechercher un patient, dossier, rendez-vous...'
              }
              type="search"
            />
          </div>
        </div>

        {/* Right: Telemetry active pill, Notification bell, Doctor avatar & dropdown */}
        <div className="flex items-center gap-space-sm sm:gap-space-md min-w-max justify-end">
          {role === 'ADMIN' ? (
            <div className="hidden xl:flex items-center gap-space-xs px-space-sm py-1 rounded-full bg-primary-container/20 select-none">
              <span className="w-2 h-2 rounded-full bg-primary"></span>
              <span className="font-label-md text-label-md text-on-surface font-semibold">
                Portail Administration
              </span>
            </div>
          ) : (
            <div className="hidden xl:flex items-center gap-space-xs px-space-sm py-1 rounded-full bg-secondary-container/30 select-none">
              <span className="w-2 h-2 rounded-full bg-secondary animate-pulse"></span>
              <span className="font-label-md text-label-md text-on-secondary-container font-semibold">
                IA Clinique Active
              </span>
            </div>
          )}

          {/* Notifications */}
          <div className="relative">
            <button
              aria-label={notificationCount ? `${notificationCount} rapport(s) IA à valider` : 'Notifications'}
              title={notificationCount ? `${notificationCount} rapport(s) IA à valider` : 'Aucune notification'}
              className="relative p-2 text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors rounded-lg focus:outline-none"
              type="button"
              onClick={() => role === 'DOCTOR' && onNavigate('/dashboard')}
            >
              <Icon name="notifications" size={22} />
              {notificationCount > 0 && (
                <span className="absolute top-1 right-1 flex items-center justify-center min-w-[18px] h-[18px] px-1 rounded-full bg-error text-on-error font-label-sm text-[10px] font-bold leading-none animate-in zoom-in">
                  {notificationCount}
                </span>
              )}
            </button>
          </div>

          {/* User profile with dropdown */}
          <div className="relative">
            <button
              type="button"
              className="flex items-center gap-space-sm pl-space-xs sm:pl-space-sm py-1 rounded-lg hover:bg-surface-container-low transition-colors focus:outline-none cursor-pointer"
              onClick={() => setUserMenuOpen((prev) => !prev)}
              aria-expanded={userMenuOpen}
              aria-haspopup="true"
            >
              <div className="relative flex-shrink-0">
                <div
                  aria-hidden="true"
                  className="w-8 h-8 rounded-full bg-primary-fixed text-on-primary-fixed ring-1 ring-card-border flex items-center justify-center text-[12px] font-semibold"
                >
                  {String(profile?.nom || (role === 'ADMIN' ? 'Admin' : role === 'PATIENT' ? 'Patient' : 'Dr'))
                    .split(/\s+/)
                    .map((w) => w[0])
                    .slice(0, 2)
                    .join('')
                    .toUpperCase()}
                </div>
                <span className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-secondary ring-2 ring-surface-container-lowest"></span>
              </div>
              <div className="hidden md:flex flex-col text-left">
                <span className="font-body-md-medium text-body-md-medium text-on-surface leading-tight">
                  {profile?.nom ? `${profile.role === 'DOCTOR' ? 'Dr. ' : ''}${profile.nom}` : (role === 'ADMIN' ? 'Administrateur' : (role === 'PATIENT' ? 'Patient' : 'Dr. Praticien'))}
                </span>
                <span className="font-label-sm text-label-sm text-on-surface-variant leading-tight">
                  {profile?.specialite
                    ? (profile.specialite.charAt(0) + profile.specialite.slice(1).toLowerCase().replace(/_/g, ' '))
                    : (profile?.role === 'ADMIN' ? 'Direction Hospitalière' : (role === 'PATIENT' ? (profile?.cin ? `CIN : ${profile.cin}` : 'Espace Patient') : 'Praticien'))}
                </span>
              </div>
              <Icon name="expand_more" size={18} className="text-on-surface-variant hidden sm:inline-block" />
            </button>

            {/* Dropdown Menu */}
            {userMenuOpen && (
              <div
                className="absolute right-0 mt-2 w-56 rounded-xl bg-surface-container-lowest shadow-modal border border-card-border p-1.5 z-50 animate-in fade-in zoom-in-95 duration-150"
                role="menu"
              >
                <div className="px-3 py-2 border-b border-card-border/60 mb-1">
                  <p className="font-body-md-medium text-body-md-medium text-on-surface">
                    {profile?.nom ? `${profile.role === 'DOCTOR' ? 'Dr. ' : ''}${profile.nom}` : (role === 'ADMIN' ? 'Administrateur Système' : (role === 'PATIENT' ? 'Patient' : 'Dr. Praticien'))}
                  </p>
                  <p className="font-label-sm text-label-sm text-outline truncate">
                    {profile?.email || (profile?.cin ? `CIN : ${profile.cin}` : (role === 'ADMIN' ? 'admin@hopital-intelligent.tn' : ''))}
                  </p>
                  <span className="inline-block mt-1 px-2 py-0.5 rounded text-[10px] font-semibold bg-secondary-container/30 text-on-secondary-container">
                    {profile?.specialite
                      ? `Service • ${profile.specialite.charAt(0) + profile.specialite.slice(1).toLowerCase().replace(/_/g, ' ')}`
                      : (profile?.role === 'ADMIN' ? 'Administration' : (role === 'PATIENT' ? 'Espace Patient' : 'Chef de Service'))}
                  </span>
                </div>

                {role === 'ADMIN' ? (
                  <button
                    type="button"
                    className="w-full flex items-center gap-2 px-3 py-2 text-left rounded-lg text-body-md font-body-md text-on-surface hover:bg-surface-container-low transition-colors cursor-pointer"
                    onClick={() => {
                      setUserMenuOpen(false)
                      onNavigate('/admin')
                    }}
                    role="menuitem"
                  >
                    <Icon name="manage_accounts" size={18} className="text-outline" />
                    <span>Gestion des Médecins</span>
                  </button>
                ) : role === 'PATIENT' ? (
                  <button
                    type="button"
                    className="w-full flex items-center gap-2 px-3 py-2 text-left rounded-lg text-body-md font-body-md text-on-surface hover:bg-surface-container-low transition-colors cursor-pointer"
                    onClick={() => {
                      setUserMenuOpen(false)
                      onNavigate('/patient')
                    }}
                    role="menuitem"
                  >
                    <Icon name="folder_shared" size={18} className="text-outline" />
                    <span>Mon Dossier Médical</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="w-full flex items-center gap-2 px-3 py-2 text-left rounded-lg text-body-md font-body-md text-on-surface hover:bg-surface-container-low transition-colors cursor-pointer"
                    onClick={() => {
                      setUserMenuOpen(false)
                      onNavigate('/agenda')
                    }}
                    role="menuitem"
                  >
                    <Icon name="calendar_month" size={18} className="text-outline" />
                    <span>Mon Emploi du Temps</span>
                  </button>
                )}

                <button
                  type="button"
                  className="w-full flex items-center gap-2 px-3 py-2 text-left rounded-lg text-body-md font-body-md text-on-surface hover:bg-surface-container-low transition-colors cursor-pointer"
                  onClick={() => {
                    setUserMenuOpen(false)
                    clearSession() // App.jsx redirige vers /login automatiquement
                  }}
                  role="menuitem"
                >
                  <Icon name="logout" size={18} className="text-error" />
                  <span className="text-error">Déconnexion</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  )
}

export default Navbar
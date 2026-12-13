import React from 'react'
import { cn } from '../../lib/utils'
import { Icon } from '../ui/Icon'
import { clearSession } from '@/lib/api'
import { useAuth } from '@/lib/auth'

const NAV_ITEMS = [
  {
    label: 'Tableau de Bord',
    path: '/dashboard',
    icon: 'dashboard',
    roles: ['DOCTOR'],
  },
  {
    label: 'Assistant & Rendez-vous',
    path: '/assistant',
    icon: 'smart_toy',
    roles: ['PATIENT'],
  },
  {
    label: 'Mon dossier médical',
    path: '/mon-dossier',
    icon: 'folder_shared',
    roles: ['PATIENT'],
  },
  {
    label: 'Dossiers Patients',
    path: '/patient',
    icon: 'folder_shared',
    roles: ['DOCTOR'],
  },
  {
    label: 'Agenda & Visites',
    path: '/agenda',
    icon: 'calendar_clock',
    roles: ['DOCTOR'],
  },
  {
    label: 'Triage & Urgences IA',
    path: '/#triage',
    icon: 'emergency',
    roles: ['DOCTOR'],
  },
  {
    label: 'Diagnostics & ECG',
    path: '/ai-report',
    icon: 'ecg_heart',
    roles: ['DOCTOR'],
  },
  {
    label: 'Gestion des Médecins',
    path: '/admin',
    icon: 'manage_accounts',
    roles: ['ADMIN'], // seul l'admin peut y accéder
  },
  {
    label: 'Robot guide',
    path: '/admin/robot',
    icon: 'smart_toy',
    roles: ['ADMIN'], // trajets, tests Aller / Retour : admin uniquement
  },
]

export function Sidebar({ currentRoute, onNavigate, mobileOpen, onCloseMobile }) {
  const { role } = useAuth()
  const items = NAV_ITEMS.filter((item) => !item.roles || item.roles.includes(role))

  const isCurrentActive = (itemPath) => {
    if (itemPath === '/dashboard') return currentRoute === '/dashboard'
    if (itemPath === '/#triage') return currentRoute.includes('triage')
    if (itemPath === '/admin') return currentRoute === '/admin' || currentRoute === '/admin/doctors'
    return currentRoute.startsWith(itemPath)
  }

  return (
    <>
      {/* Mobile Backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-inverse-surface/40 backdrop-blur-xs lg:hidden animate-in fade-in"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        className={cn(
          'fixed left-0 top-16 bottom-0 w-64 bg-surface-container-lowest shadow-[0_1px_8px_rgba(0,0,0,0.04)] border-r border-card-border/60 z-40 flex flex-col justify-between py-space-md transition-transform duration-300 lg:translate-x-0',
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        )}
      >
        <div className="flex flex-col gap-space-sm px-space-sm overflow-y-auto">
          <div className="px-space-sm py-space-xs flex items-center justify-between">
            <span className="font-label-sm text-label-sm uppercase tracking-wider text-outline font-semibold">
              {role === 'ADMIN' ? 'Espace Administration' : 'Navigation Clinique'}
            </span>
            <button
              type="button"
              className="lg:hidden text-outline hover:text-on-surface p-1"
              onClick={onCloseMobile}
              aria-label="Fermer le menu"
            >
              <Icon name="close" size={18} />
            </button>
          </div>

          <nav className="flex flex-col gap-1">
            {items.map((item) => {
              const active = isCurrentActive(item.path)
              return (
                <button
                  key={item.label}
                  type="button"
                  className={cn(
                    'flex items-center gap-space-sm px-space-sm py-2.5 rounded-lg transition-all font-body-md text-body-md text-left cursor-pointer w-full',
                    active
                      ? 'bg-primary-container text-on-primary font-body-md-medium shadow-sm'
                      : 'text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface'
                  )}
                  onClick={() => {
                    onNavigate(item.path)
                    onCloseMobile?.()
                  }}
                  aria-current={active ? 'page' : undefined}
                >
                  <Icon
                    name={item.icon}
                    size={20}
                    className={cn(active ? 'text-on-primary' : 'text-outline')}
                  />
                  <span>{item.label}</span>
                </button>
              )
            })}
          </nav>
        </div>

        {/* Bottom Section: Logout */}
        <div className="px-space-sm flex flex-col gap-1 pt-2 border-t border-card-border/40">
          <button
            type="button"
            className="flex items-center gap-space-sm px-space-sm py-2 rounded-lg text-error hover:bg-error-container/30 transition-all font-body-md text-body-md text-left w-full cursor-pointer"
            onClick={() => {
              onCloseMobile?.()
              clearSession() // App.jsx redirige vers /login automatiquement
            }}
          >
            <Icon name="logout" size={20} className="text-error" />
            <span>Se déconnecter</span>
          </button>
        </div>
      </aside>
    </>
  )
}

export default Sidebar
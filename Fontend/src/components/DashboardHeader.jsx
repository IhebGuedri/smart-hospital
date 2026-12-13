import React from 'react'
import { Icon } from '@/components/ui/Icon'
import { useProfile } from '@/hooks/useProfile'

const SPECIALTY_FR = {
  CARDIOLOGY: 'Service Cardiologie & Soins Intensifs',
  DERMATOLOGY: 'Service Dermatologie',
  NEUROLOGY: 'Service Neurologie',
  PEDIATRICS: 'Service Pédiatrie',
  ORTHOPEDICS: 'Service Orthopédie',
  GYNECOLOGY: 'Service Gynécologie',
  ONCOLOGY: 'Service Oncologie',
  PSYCHIATRY: 'Service Psychiatrie',
  RADIOLOGY: 'Service Radiologie',
  UROLOGY: 'Service Urologie',
}

const SPECIALTY_ICONS = {
  CARDIOLOGY: 'cardiology',
  NEUROLOGY: 'neurology',
  RADIOLOGY: 'radiology',
  PSYCHIATRY: 'psychology',
}

function getSpecialtyInfo(specialite) {
  if (!specialite) return { label: '', icon: 'stethoscope' }
  const key = String(specialite).toUpperCase()
  const label = SPECIALTY_FR[key] || (
    'Service ' + String(specialite).replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase())
  )
  const icon = SPECIALTY_ICONS[key] || 'stethoscope'
  return { label, icon }
}

// Correspond à DoctorProfileResponse(nom, age, email, role, specialite)
function readProfile(profile) {
  const { label, icon } = getSpecialtyInfo(profile?.specialite)
  return {
    name: profile?.nom ?? '',
    title: String(profile?.role ?? '').toUpperCase() === 'DOCTOR' ? 'Dr. ' : '',
    specialty: label,
    specialtyIcon: icon,
  }
}

export function DashboardHeader({
  onNavigate,
  profile: profileProp,
  loading: loadingProp,
  error: errorProp,
}) {
  const hook = useProfile()
  const profile = profileProp !== undefined ? profileProp : hook.profile
  const loading = loadingProp !== undefined ? loadingProp : hook.loading
  const error = errorProp !== undefined ? errorProp : hook.error

  const { name, title, specialty, specialtyIcon } = readProfile(profile)

  const today = new Date().toLocaleDateString('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })

  return (
    <div className="flex flex-col md:flex-row md:items-center justify-between gap-space-md">
      <div className="flex flex-col">
        <div className="flex items-center gap-space-sm mb-1 flex-wrap">
          <h1 className="font-headline-lg text-headline-lg text-on-surface tracking-tight font-semibold">
            {loading ? (
              <span
                className="inline-block h-8 w-56 rounded bg-surface-container-high animate-pulse align-middle"
                aria-label="Chargement du profil"
              />
            ) : (
              <>Bonjour{name ? `, ${title}${name}` : ''}</>
            )}
          </h1>
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-secondary-container/40 text-on-secondary-container font-label-md text-label-md">
            <span className="w-1.5 h-1.5 rounded-full bg-secondary mr-1.5 animate-ping"></span>
            En service actif
          </span>
        </div>

        <div className="flex items-center gap-space-md text-on-surface-variant font-body-md text-body-md flex-wrap">
          <span className="flex items-center gap-1">
            <Icon name="calendar_today" size={18} className="text-outline" />
            <span className="capitalize">{today}</span>
          </span>
          {specialty && (
            <>
              <span className="text-outline-variant">•</span>
              <span className="flex items-center gap-1 font-body-md-medium text-primary">
                <Icon name={specialtyIcon} size={18} />
                <span>{specialty}</span>
              </span>
            </>
          )}
        </div>

        {error && (
          <p role="status" className="mt-1 font-label-sm text-label-sm text-error">
            Impossible de charger votre profil : {error}
          </p>
        )}
      </div>

      <div className="flex items-center gap-space-sm flex-wrap">
        <button
          className="flex items-center gap-2 h-10 px-4 rounded-lg bg-surface-container-lowest text-on-surface shadow-xs hover:bg-surface-container-low transition-colors font-body-md-medium text-body-md-medium border border-card-border/60 cursor-pointer"
          type="button"
          onClick={() => onNavigate('/agenda')}
        >
          <Icon name="history" size={20} className="text-outline" />
          <span>Historique d'astreinte</span>
        </button>
        <button
          className="flex items-center gap-2 h-10 px-4 rounded-lg bg-primary-container text-on-primary shadow-sm hover:brightness-105 transition-all font-body-md-medium text-body-md-medium cursor-pointer"
          type="button"
          onClick={() => onNavigate('/patient')}
        >
          <Icon name="add_circle" size={20} />
          <span>Nouveau Dossier</span>
        </button>
      </div>
    </div>
  )
}

export default DashboardHeader
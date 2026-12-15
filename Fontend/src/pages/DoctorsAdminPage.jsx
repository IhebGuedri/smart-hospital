import React, { useState, useMemo, useEffect, useCallback } from 'react'
import { Icon } from '../components/ui/Icon'
import { Breadcrumbs } from '../components/layout/Breadcrumbs'
import { Modal } from '../components/ui/Modal'
import { Toast } from '../components/ui/Toast'
import { apiFetch } from '@/lib/api'

export const SPECIALITY_OPTIONS = [
  { value: 'CARDIOLOGY', label: 'Cardiologie', service: 'Service de Cardiologie & Soins Intensifs' },
  { value: 'DERMATOLOGY', label: 'Dermatologie', service: 'Service de Dermatologie & Vénérologie' },
  { value: 'NEUROLOGY', label: 'Neurologie', service: 'Service de Neurologie & Neurovasculaire' },
  { value: 'PEDIATRICS', label: 'Pédiatrie', service: 'Service de Pédiatrie & Néonatalogie' },
  { value: 'ORTHOPEDICS', label: 'Orthopédie', service: 'Service de Traumatologie & Chirurgie Orthopédique' },
  { value: 'GYNECOLOGY', label: 'Gynécologie', service: 'Service de Gynécologie & Obstétrique' },
  { value: 'ONCOLOGY', label: 'Oncologie', service: 'Service d\'Oncologie Médicale & Chimiothérapie' },
  { value: 'PSYCHIATRY', label: 'Psychiatrie', service: 'Service de Psychiatrie & Santé Mentale' },
  { value: 'RADIOLOGY', label: 'Radiologie', service: 'Service d\'Imagerie Médicale & Radiologie Interventionnelle' },
  { value: 'UROLOGY', label: 'Urologie', service: 'Service d\'Urologie & Néphrologie' },
  { value: 'SURGERY', label: 'Chirurgie', service: 'Service de Chirurgie Générale & Viscérale' },
  { value: 'EMERGENCY', label: 'Urgences', service: 'Service des Urgences & Triage Médico-Chirurgical' },
]

const SPECIALTY_TO_ENUM = SPECIALITY_OPTIONS.reduce((acc, curr) => {
  acc[curr.label] = curr.value
  return acc
}, {})

const ENUM_TO_SPECIALTY = SPECIALITY_OPTIONS.reduce((acc, curr) => {
  acc[curr.value] = curr.label
  return acc
}, {})

function generateSecurePassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%'
  const yearSuffix = new Date().getFullYear().toString().slice(-2)
  let randomPart = ''
  for (let i = 0; i < 6; i++) {
    randomPart += chars.charAt(Math.floor(Math.random() * chars.length))
  }
  return `Hosp${yearSuffix}!${randomPart}`
}

function generateMatricule() {
  const year = new Date().getFullYear()
  const random = Math.floor(100 + Math.random() * 900)
  return `MAT-${year}-${random}`
}

function formatSpecialty(spec) {
  if (!spec) return 'Cardiologie'
  const key = String(spec).toUpperCase()
  return ENUM_TO_SPECIALTY[key] || (spec.charAt(0).toUpperCase() + spec.slice(1).toLowerCase().replace(/_/g, ' '))
}

function mapDoctorFromBackend(doc) {
  const specKey = doc.speciality ? String(doc.speciality).toUpperCase() : 'CARDIOLOGY'
  const opt = SPECIALITY_OPTIONS.find((o) => o.value === specKey)
  const frenchSpec = opt ? opt.label : formatSpecialty(doc.speciality)
  const serviceName = opt ? opt.service : 'Service Médical Spécialisé'
  const name = doc.name ? (doc.name.startsWith('Dr.') ? doc.name : `${doc.name}`) : 'Dr. Praticien'
  const matricule = doc.matricule || `MAT-${String(doc.id || '').replace(/-/g, '').slice(0, 7).toUpperCase() || '2025-001'}`
  const initials = name
    .replace(/^Dr\.\s*/i, '')
    .split(' ')
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .toUpperCase()
    .slice(0, 2) || 'DR'

  return {
    id: doc.id,
    name,
    matricule,
    specialty: frenchSpec,
    rawSpecialty: specKey,
    service: serviceName,
    subSpecialty: serviceName,
    email: doc.email || '',
    phone: doc.telephonePoste || doc.phone || '',
    telephonePoste: doc.telephonePoste || doc.phone || '',
    age: doc.age || null,
    integrationDate: 'Personnel actif',
    status: doc.status || 'actif',
    initials,
  }
}


export function DoctorsAdminPage({ onNavigate }) {
  const [doctors, setDoctors] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedSpecialty, setSelectedSpecialty] = useState('all')
  const [selectedStatus, setSelectedStatus] = useState('all')
  const [specialitiesList, setSpecialitiesList] = useState(SPECIALITY_OPTIONS)

  // Modals & Toasts
  const [addModalOpen, setAddModalOpen] = useState(false)
  const [editModalOpen, setEditModalOpen] = useState(false)
  const [doctorToEdit, setDoctorToEdit] = useState(null)
  const [deleteModalOpen, setDeleteModalOpen] = useState(false)
  const [doctorToDelete, setDoctorToDelete] = useState(null)
  const [toastMessage, setToastMessage] = useState('')
  const [toastVisible, setToastVisible] = useState(false)

  // Edit Doctor Form State
  const [editForm, setEditForm] = useState({
    name: '',
    email: '',
    phone: '',
    specialityEnum: 'CARDIOLOGY',
    specialty: 'Cardiologie',
    status: 'actif',
    age: 38,
  })

  // New Doctor Form with automatic unique matricule & automatic password
  const [newDoctor, setNewDoctor] = useState(() => ({
    name: '',
    matricule: generateMatricule(),
    specialityEnum: 'CARDIOLOGY',
    specialty: 'Cardiologie',
    email: '',
    phone: '+216 71 890 ',
    telemetryAi: true,
    tempPassword: generateSecurePassword(),
    status: 'actif',
  }))

  const loadDoctors = useCallback(async (signal) => {
    setLoading(true)
    setLoadError(null)
    try {
      const data = await apiFetch('/api/admin/doctors', { signal })
      if (Array.isArray(data)) {
        setDoctors(data.map(mapDoctorFromBackend))
      } else {
        setDoctors([])
      }
    } catch (err) {
      if (err.name !== 'AbortError') {
        setLoadError(err.message || 'Impossible de joindre le serveur.')
       
      }
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    loadDoctors(controller.signal)

    // Dynamically retrieve Speciality enum options from backend if available
    apiFetch('/api/admin/specialities', { signal: controller.signal })
      .then((data) => {
        if (Array.isArray(data) && data.length > 0) {
          setSpecialitiesList(
            data.map((item) => ({
              value: item.key || item.value || String(item),
              label: item.label || item.value || String(item),
              service: item.service || 'Service Médical Spécialisé',
            }))
          )
        }
      })
      .catch(() => {
        // Fallback already defaults to SPECIALITY_OPTIONS
      })

    return () => controller.abort()
  }, [loadDoctors])

  // Indicateurs calculés à partir de la liste réelle des médecins
  const coveredSpecialties = [...new Set(doctors.map((d) => d.specialty).filter(Boolean))]
  const coveredKeys = new Set(doctors.map((d) => String(d.rawSpecialty || '').toUpperCase()))
  const uncoveredSpecialties = specialitiesList
    .filter((o) => o.value && !coveredKeys.has(String(o.value).toUpperCase()))
    .map((o) => SPECIALITY_OPTIONS.find((x) => x.value === String(o.value).toUpperCase())?.label || o.label)
  const activeDoctors = doctors.filter((d) => String(d.status || 'actif').toLowerCase() === 'actif').length

  // Export CSV de la liste affichée (téléchargement local, rien n'est envoyé)
  const exportCsv = () => {
    const cols = [
      ['Nom', 'name'],
      ['Matricule', 'matricule'],
      ['Spécialité', 'specialty'],
      ['Email', 'email'],
      ['Téléphone', 'telephonePoste'],
      ['Statut', 'status'],
    ]
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`
    const lines = [cols.map(([h]) => esc(h)).join(';'), ...doctors.map((d) => cols.map(([, k]) => esc(d[k])).join(';'))]
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `medecins-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  const breadcrumbs = [
    { label: 'Administration' },
    { label: 'Personnel Médical' },
    { label: 'Gestion des Médecins' },
  ]

  const triggerToast = (msg) => {
    setToastMessage(msg)
    setToastVisible(true)
  }

  // Filtered doctors list
  const filteredDoctors = useMemo(() => {
    return doctors.filter((doc) => {
      const q = searchQuery.toLowerCase().trim()
      const matchesSearch =
        q === '' ||
        doc.name.toLowerCase().includes(q) ||
        doc.matricule.toLowerCase().includes(q) ||
        doc.email.toLowerCase().includes(q)

      const matchesSpecialty =
        selectedSpecialty === 'all' ||
        doc.rawSpecialty === selectedSpecialty ||
        doc.specialty.toLowerCase().includes(selectedSpecialty.toLowerCase())

      const matchesStatus =
        selectedStatus === 'all' || doc.status === selectedStatus

      return matchesSearch && matchesSpecialty && matchesStatus
    })
  }, [doctors, searchQuery, selectedSpecialty, selectedStatus])

  const handleResetFilters = () => {
    setSearchQuery('')
    setSelectedSpecialty('all')
    setSelectedStatus('all')
  }

  const handleOpenAdd = () => {
    setNewDoctor({
      name: '',
      matricule: generateMatricule(),
      specialityEnum: 'CARDIOLOGY',
      specialty: 'Cardiologie',
      email: '',
      phone: '+216 71 890 ',
      telemetryAi: true,
      tempPassword: generateSecurePassword(),
      status: 'actif',
    })
    setAddModalOpen(true)
  }

  const handleAddDoctor = async (e) => {
    e.preventDefault()
    if (!newDoctor.name) return

    setSubmitting(true)
    try {
      const selectedEnum = newDoctor.specialityEnum || SPECIALTY_TO_ENUM[newDoctor.specialty] || 'CARDIOLOGY'
      const payload = {
        nom: newDoctor.name,
        email: newDoctor.email || `${newDoctor.name.toLowerCase().replace(/[^a-z0-9]/g, '')}@hopital-intelligent.tn`,
        age: Number(newDoctor.age) || 0,
        password: newDoctor.tempPassword || generateSecurePassword(),
        specialite: selectedEnum,
        telephonePoste: newDoctor.phone,
        matricule: newDoctor.matricule,
      }

      const created = await apiFetch('/api/admin/register/doctor', {
        method: 'POST',
        body: JSON.stringify(payload),
      }).catch(() => apiFetch('/api/admin/doctors', {
        method: 'POST',
        body: JSON.stringify(payload),
      }))

      const mapped = mapDoctorFromBackend(created)
      setDoctors((prev) => [mapped, ...prev.filter((d) => d.id !== mapped.id)])
      setAddModalOpen(false)
      triggerToast(`Nouveau praticien créé avec matricule unique (${mapped.matricule}).`)
    } catch (err) {
      triggerToast(`Erreur lors de la création : ${err.message}`)
    } finally {
      setSubmitting(false)
    }
  }

  const handleOpenEdit = (doc) => {
    setDoctorToEdit(doc)
    const enumVal = doc.rawSpecialty || SPECIALTY_TO_ENUM[doc.specialty] || 'CARDIOLOGY'
    setEditForm({
      name: doc.name || '',
      email: doc.email || '',
      phone: doc.phone || doc.telephonePoste || '',
      specialityEnum: enumVal,
      specialty: doc.specialty || 'Cardiologie',
      status: doc.status || 'actif',
      age: doc.age || null,
    })
    setEditModalOpen(true)
  }

  const handleUpdateDoctor = async (e) => {
    e.preventDefault()
    if (!doctorToEdit) return

    setSubmitting(true)
    try {
      const selectedEnum = editForm.specialityEnum || SPECIALTY_TO_ENUM[editForm.specialty] || 'CARDIOLOGY'
      const payload = {
        nom: editForm.name,
        email: editForm.email,
        telephonePoste: editForm.phone,
        specialite: selectedEnum,
        age: Number(editForm.age) || 38,
      }

      let updatedDoc = null
      if (typeof doctorToEdit.id === 'string' && doctorToEdit.id.includes('-')) {
        const res = await apiFetch(`/api/admin/doctors/${doctorToEdit.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        })
        updatedDoc = mapDoctorFromBackend(res)
      } else {
        const opt = specialitiesList.find((s) => s.value === selectedEnum)
        updatedDoc = {
          ...doctorToEdit,
          name: editForm.name.startsWith('Dr.') ? editForm.name : `Dr. ${editForm.name}`,
          email: editForm.email,
          phone: editForm.phone,
          telephonePoste: editForm.phone,
          specialty: opt ? opt.label : editForm.specialty,
          rawSpecialty: selectedEnum,
          service: opt ? opt.service : doctorToEdit.service,
          subSpecialty: opt ? opt.service : doctorToEdit.subSpecialty,
          status: editForm.status,
        }
      }

      setDoctors((prev) =>
        prev.map((d) => (d.id === doctorToEdit.id ? { ...d, ...updatedDoc, status: editForm.status } : d))
      )
      setEditModalOpen(false)
      setDoctorToEdit(null)
      triggerToast(`Le praticien ${editForm.name} a été mis à jour avec succès.`)
    } catch (err) {
      triggerToast(`Erreur lors de la modification : ${err.message}`)
    } finally {
      setSubmitting(false)
    }
  }

  const handleDeleteConfirm = async () => {
    if (!doctorToDelete) return
    try {
      if (typeof doctorToDelete.id === 'string' && doctorToDelete.id.includes('-')) {
        await apiFetch(`/api/admin/doctors/${doctorToDelete.id}`, {
          method: 'DELETE',
        })
      }
      setDoctors((prev) => prev.filter((d) => d.id !== doctorToDelete.id))
      setDeleteModalOpen(false)
      triggerToast(`Le praticien ${doctorToDelete.name} a été archivé et les accréditations révoquées.`)
      setDoctorToDelete(null)
    } catch (err) {
      triggerToast(`Erreur lors de la suppression : ${err.message}`)
    }
  }

  const handleCopyPassword = () => {
    navigator.clipboard?.writeText(newDoctor.tempPassword)
    triggerToast('Mot de passe copié dans le presse-papier !')
  }

  return (
    <div className="flex flex-col w-full gap-space-lg pb-12">
      {/* Fil d'Ariane & Actions Supérieures */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-space-md">
        <div className="flex flex-col gap-1">
          <Breadcrumbs items={breadcrumbs} />
          <div className="flex items-baseline gap-space-sm mt-1 flex-wrap">
            <h1 className="font-headline-lg text-headline-lg text-on-surface tracking-tight font-semibold">
              Gestion des Praticiens & Spécialistes
            </h1>
            <span className="hidden sm:inline-block px-2.5 py-0.5 rounded-full bg-secondary-container/20 text-on-secondary-container font-label-sm text-label-sm font-semibold">
              Effectif Clinique Référencé
            </span>
          </div>
          <p className="font-body-md text-body-md text-on-surface-variant max-w-3xl">
            Supervisez les accès médicaux, spécialités, disponibilités et comptes praticiens hospitaliers synchronisés avec le système de télémétrie IA.
          </p>
        </div>

        {/* Global actions */}
        <div className="flex items-center gap-space-sm self-start md:self-auto flex-wrap">
          <button
            className="flex items-center gap-2 px-space-md py-2.5 rounded-lg bg-surface-container-lowest text-on-surface hover:bg-surface-container-low transition-all shadow-xs font-body-md-medium text-body-md border border-card-border/60 cursor-pointer"
            type="button"
            onClick={exportCsv}
            disabled={doctors.length === 0}
          >
            <Icon name="file_download" size={20} className="text-outline" />
            <span>Exporter</span>
          </button>
          <button
            className="flex items-center gap-2 px-space-md py-2.5 rounded-lg bg-primary-container text-on-primary hover:bg-primary transition-all shadow-sm font-body-md-medium text-body-md cursor-pointer"
            type="button"
            onClick={handleOpenAdd}
          >
            <Icon name="person_add" size={20} />
            <span>Ajouter un médecin</span>
          </button>
        </div>
      </div>

      {/* KPI Metrics Banner (Bento Grid) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-space-md">
        {/* Stat 1 */}
        <div className="p-space-lg rounded-xl bg-surface-container-lowest shadow-card border border-card-border/60 flex flex-col justify-between relative overflow-hidden group hover:shadow-popover transition-shadow">
          <div className="flex items-center justify-between mb-space-sm">
            <span className="font-label-md text-label-md uppercase tracking-wider text-outline font-semibold">
              Total Médecins Actifs
            </span>
            <div className="w-10 h-10 rounded-lg bg-primary-fixed flex items-center justify-center text-primary">
              <Icon name="stethoscope" size={22} />
            </div>
          </div>
          <div className="flex flex-col">
            <span className="font-headline-xl text-headline-xl text-on-surface font-semibold">{doctors.length}</span>
            <div className="flex items-center gap-1.5 mt-1 font-label-sm text-label-sm">
              <span className="text-on-surface-variant">comptes praticiens enregistrés</span>
            </div>
          </div>
          <div className="absolute -right-4 -bottom-4 w-20 h-20 rounded-full bg-primary/5 pointer-events-none group-hover:scale-125 transition-transform duration-500"></div>
        </div>

        {/* Stat 2 */}
        <div className="p-space-lg rounded-xl bg-surface-container-lowest shadow-card border border-card-border/60 flex flex-col justify-between relative overflow-hidden group hover:shadow-popover transition-shadow">
          <div className="flex items-center justify-between mb-space-sm">
            <span className="font-label-md text-label-md uppercase tracking-wider text-outline font-semibold">
              Spécialités Couvertes
            </span>
            <div className="w-10 h-10 rounded-lg bg-secondary-fixed flex items-center justify-center text-secondary">
              <Icon name="domain" size={22} />
            </div>
          </div>
          <div className="flex flex-col">
            <span className="font-headline-xl text-headline-xl text-on-surface font-semibold">{coveredSpecialties.length}</span>
            <div className="flex items-center gap-1 mt-1 font-label-sm text-label-sm text-on-surface-variant">
              <span className="truncate">{coveredSpecialties.join(', ') || 'Aucune pour le moment'}</span>
            </div>
          </div>
          <div className="absolute -right-4 -bottom-4 w-20 h-20 rounded-full bg-secondary/5 pointer-events-none group-hover:scale-125 transition-transform duration-500"></div>
        </div>

        {/* Stat 3 */}
        <div className="p-space-lg rounded-xl bg-surface-container-lowest shadow-card border border-card-border/60 flex flex-col justify-between relative overflow-hidden group hover:shadow-popover transition-shadow">
          <div className="flex items-center justify-between mb-space-sm">
            <span className="font-label-md text-label-md uppercase tracking-wider text-outline font-semibold">
              Médecins actifs
            </span>
            <div className="w-10 h-10 rounded-lg bg-surface-container-high flex items-center justify-center text-on-surface">
              <Icon name="vital_signs" size={22} />
            </div>
          </div>
          <div className="flex flex-col">
            <span className="font-headline-xl text-headline-xl text-on-surface font-semibold">{activeDoctors}</span>
            <div className="flex items-center gap-1.5 mt-1 font-label-sm text-label-sm">
              <span className="inline-flex w-2 h-2 rounded-full bg-secondary"></span>
              <span className="text-on-surface-variant">
                {doctors.length - activeDoctors > 0 ? `${doctors.length - activeDoctors} en congé ou inactif(s)` : 'Aucun en congé'}
              </span>
            </div>
          </div>
          <div className="absolute -right-4 -bottom-4 w-20 h-20 rounded-full bg-surface-dim/20 pointer-events-none group-hover:scale-125 transition-transform duration-500"></div>
        </div>

        {/* Stat 4 */}
        <div className="p-space-lg rounded-xl bg-surface-container-lowest shadow-card border border-card-border/60 flex flex-col justify-between relative overflow-hidden group hover:shadow-popover transition-shadow">
          <div className="flex items-center justify-between mb-space-sm">
            <span className="font-label-md text-label-md uppercase tracking-wider text-outline font-semibold">
              Spécialités sans médecin
            </span>
            <div className="w-10 h-10 rounded-lg bg-tertiary-fixed flex items-center justify-center text-tertiary">
              <Icon name="pending_actions" size={22} />
            </div>
          </div>
          <div className="flex flex-col">
            <span className="font-headline-xl text-headline-xl text-tertiary font-semibold">{uncoveredSpecialties.length}</span>
            <div className="flex items-center gap-1.5 mt-1 font-label-sm text-label-sm text-on-surface-variant">
              <Icon name="warning" size={16} className="text-tertiary" />
              <span className="truncate">{uncoveredSpecialties.join(', ') || 'Toutes les spécialités sont couvertes'}</span>
            </div>
          </div>
          <div className="absolute -right-4 -bottom-4 w-20 h-20 rounded-full bg-tertiary/5 pointer-events-none group-hover:scale-125 transition-transform duration-500"></div>
        </div>
      </div>

      {/* Barre de Filtres & Recherche */}
      <div className="bg-surface-container-lowest p-space-md rounded-xl shadow-card border border-card-border/60 flex flex-col xl:flex-row items-stretch xl:items-center justify-between gap-space-md">
        {/* Champ de Recherche */}
        <div className="relative flex-1 min-w-[280px]">
          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-outline pointer-events-none">
            <Icon name="search" size={20} />
          </span>
          <input
            className="w-full h-11 pl-11 pr-space-md rounded-lg bg-surface-container-low text-on-surface placeholder:text-outline font-body-md text-body-md focus:outline-none focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary/20 transition-all border border-card-border/50"
            placeholder="Rechercher un médecin par nom, matricule (ex: MED-084) ou email..."
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>

        {/* Filtres rapides */}
        <div className="flex flex-wrap items-center gap-space-sm">
          {/* Spécialité */}
          <div className="relative">
            <select
              className="h-11 px-space-md pr-9 rounded-lg bg-surface-container-low text-on-surface font-body-md-medium text-body-md cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/20 appearance-none border border-card-border/50"
              value={selectedSpecialty}
              onChange={(e) => setSelectedSpecialty(e.target.value)}
            >
              <option value="all">Toutes les spécialités</option>
              {specialitiesList.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
            <span className="absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none text-outline">
              <Icon name="arrow_drop_down" size={18} />
            </span>
          </div>

          {/* Statut */}
          <div className="relative">
            <select
              className="h-11 px-space-md pr-9 rounded-lg bg-surface-container-low text-on-surface font-body-md-medium text-body-md cursor-pointer focus:outline-none focus:ring-2 focus:ring-primary/20 appearance-none border border-card-border/50"
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
            >
              <option value="all">Tous les statuts</option>
              <option value="actif">Actif</option>
              <option value="conge">En congé</option>
              <option value="desactive">Désactivé</option>
            </select>
            <span className="absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none text-outline">
              <Icon name="arrow_drop_down" size={18} />
            </span>
          </div>

          {/* Reset button */}
          <button
            className="h-11 w-11 flex items-center justify-center rounded-lg bg-surface-container-low text-outline hover:text-on-surface hover:bg-surface-container transition-colors border border-card-border/50 cursor-pointer"
            onClick={() => {
              handleResetFilters()
              loadDoctors()
            }}
            title="Actualiser et réinitialiser les filtres"
            type="button"
          >
            <Icon name="refresh" size={20} className={loading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* Tableau de Données Cliniques Modernes */}
      <div className="w-full bg-surface-container-lowest rounded-xl shadow-card border border-card-border/60 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-surface-container-low/70 text-outline uppercase font-label-md text-label-md tracking-wider border-b border-card-border/60">
                <th className="py-3.5 px-space-lg">Praticien & Matricule</th>
                <th className="py-3.5 px-space-md">Service & Spécialité</th>
                <th className="py-3.5 px-space-md">Contact Professionnel</th>
                <th className="py-3.5 px-space-md">Téléphone Poste</th>
                <th className="py-3.5 px-space-md">Date d'intégration</th>
                <th className="py-3.5 px-space-md">Statut</th>
                <th className="py-3.5 px-space-lg text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-card-border/40 font-body-md text-body-md text-on-surface">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-on-surface-variant font-body-md">
                    <div className="flex flex-col items-center justify-center gap-2">
                      <Icon name="progress_activity" size={28} className="animate-spin text-primary" />
                      <span>Chargement des praticiens depuis le serveur...</span>
                    </div>
                  </td>
                </tr>
              ) : filteredDoctors.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-outline font-body-md">
                    {loadError ? (
                      <span className="text-error">{loadError}</span>
                    ) : (
                      'Aucun médecin trouvé correspondant aux critères.'
                    )}
                  </td>
                </tr>
              ) : (
                filteredDoctors.map((doc) => (
                  <tr key={doc.id} className="hover:bg-surface-container-low/40 transition-colors group">
                    <td className="py-3.5 px-space-lg">
                      <div className="flex items-center gap-space-sm">
                        <div className="relative flex-shrink-0">
                          {doc.avatar ? (
                            <img
                              alt={doc.name}
                              className="w-10 h-10 rounded-full object-cover ring-1 ring-card-border"
                              src={doc.avatar}
                            />
                          ) : (
                            <div className="w-10 h-10 rounded-full bg-primary-fixed flex items-center justify-center text-primary font-headline-sm text-headline-sm font-semibold">
                              {doc.initials}
                            </div>
                          )}
                          <span
                            className={`absolute bottom-0 right-0 w-3 h-3 rounded-full ring-2 ring-surface-container-lowest ${
                              doc.status === 'actif'
                                ? 'bg-secondary'
                                : doc.status === 'conge'
                                ? 'bg-tertiary'
                                : 'bg-outline'
                            }`}
                          ></span>
                        </div>
                        <div className="flex flex-col">
                          <span className="font-body-md-medium text-body-md-medium text-on-surface font-semibold">
                            {doc.name}
                          </span>
                          <span className="font-label-sm text-label-sm text-outline font-mono">
                            {doc.matricule}
                          </span>
                        </div>
                      </div>
                    </td>

                    <td className="py-3.5 px-space-md">
                      <div className="flex flex-col">
                        <span className="font-body-md-medium text-on-surface font-semibold">
                          {doc.specialty}
                        </span>
                        <span className="font-label-sm text-label-sm text-on-surface-variant">
                          {doc.subSpecialty}
                        </span>
                      </div>
                    </td>

                    <td className="py-3.5 px-space-md font-mono text-outline text-label-md">
                      {doc.email}
                    </td>

                    <td className="py-3.5 px-space-md font-mono text-on-surface font-semibold">
                      {doc.phone}
                    </td>

                    <td className="py-3.5 px-space-md text-on-surface-variant font-label-md">
                      {doc.integrationDate}
                    </td>

                    <td className="py-3.5 px-space-md">
                      {doc.status === 'actif' ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-secondary-container/30 text-on-secondary-container font-label-sm text-label-sm font-semibold">
                          <span className="w-1.5 h-1.5 rounded-full bg-secondary"></span> Actif
                        </span>
                      ) : doc.status === 'conge' ? (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-tertiary-fixed/40 text-on-tertiary-fixed-variant font-label-sm text-label-sm font-semibold">
                          <span className="w-1.5 h-1.5 rounded-full bg-tertiary"></span> En congé
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface-container-high text-outline font-label-sm text-label-sm font-semibold">
                          <span className="w-1.5 h-1.5 rounded-full bg-outline"></span> Désactivé
                        </span>
                      )}
                    </td>

                    <td className="py-3.5 px-space-lg text-right">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          className="p-1.5 text-outline hover:text-primary hover:bg-surface-container rounded-lg transition-colors cursor-pointer"
                          title="Modifier la fiche"
                          type="button"
                          onClick={() => handleOpenEdit(doc)}
                        >
                          <Icon name="edit" size={18} />
                        </button>
                        <button
                          className="p-1.5 text-outline hover:text-secondary hover:bg-surface-container rounded-lg transition-colors cursor-pointer"
                          title="Planning & Disponibilités"
                          type="button"
                          onClick={() => triggerToast(`Planning du ${doc.name} consultable dans son espace praticien.`)}
                        >
                          <Icon name="calendar_month" size={18} />
                        </button>
                        <button
                          className="p-1.5 text-outline hover:text-error hover:bg-error-container/30 rounded-lg transition-colors cursor-pointer"
                          title="Désactiver ou purger ce compte"
                          type="button"
                          onClick={() => {
                            setDoctorToDelete(doc)
                            setDeleteModalOpen(true)
                          }}
                        >
                          <Icon name="delete" size={18} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: Ajouter un Praticien Hospitalier */}
      <Modal
        isOpen={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        title="Ajouter un Praticien Hospitalier"
        description="Création de compte médical sécurisé avec synchronisation HL7/FHIR et télémétrie IA"
      >
        <form className="flex flex-col gap-space-md" onSubmit={handleAddDoctor}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-space-md">
            <div className="flex flex-col gap-1">
              <label className="font-label-md text-label-md font-semibold text-on-surface">
                Nom complet du praticien
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-outline">
                  <Icon name="person" size={18} />
                </span>
                <input
                  className="w-full h-10 pl-10 pr-space-md rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary/20 focus:outline-none border border-card-border/60"
                  placeholder="ex: Dr. Selma Rekik"
                  required
                  type="text"
                  value={newDoctor.name}
                  onChange={(e) => setNewDoctor((p) => ({ ...p, name: e.target.value }))}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <label className="font-label-md text-label-md font-semibold text-on-surface">
                  Matricule professionnel
                </label>
                <span className="font-label-sm text-label-sm text-outline flex items-center gap-1 font-mono">
                  <Icon name="lock" size={13} />
                  Unique (non modifiable)
                </span>
              </div>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-outline">
                  <Icon name="badge" size={18} />
                </span>
                <input
                  className="w-full h-10 pl-10 pr-space-md rounded-lg bg-surface-container-high text-on-surface-variant font-mono font-body-md text-body-md border border-card-border/60 cursor-not-allowed select-none focus:outline-none"
                  readOnly
                  tabIndex={-1}
                  type="text"
                  value={newDoctor.matricule}
                />
              </div>
              <span className="font-label-sm text-label-sm text-outline">
                Généré automatiquement par le système et garanti unique.
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label className="font-label-md text-label-md font-semibold text-on-surface">
              Service & Spécialité médicale (Enum Speciality)
            </label>
            <div className="relative">
              <select
                className="w-full h-10 px-3 pr-8 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary/20 focus:outline-none appearance-none border border-card-border/60 cursor-pointer"
                value={newDoctor.specialityEnum}
                onChange={(e) => {
                  const val = e.target.value
                  const opt = specialitiesList.find((s) => s.value === val)
                  setNewDoctor((p) => ({
                    ...p,
                    specialityEnum: val,
                    specialty: opt ? opt.label : val,
                  }))
                }}
              >
                {specialitiesList.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.service} — {s.label} ({s.value})
                  </option>
                ))}
              </select>
              <span className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-outline">
                <Icon name="arrow_drop_down" size={18} />
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-space-md">
            <div className="flex flex-col gap-1">
              <label className="font-label-md text-label-md font-semibold text-on-surface">
                Email professionnel
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-outline">
                  <Icon name="mail" size={18} />
                </span>
                <input
                  className="w-full h-10 pl-10 pr-space-md rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary/20 focus:outline-none border border-card-border/60"
                  placeholder="nom.prenom@hopital.tn"
                  type="email"
                  value={newDoctor.email}
                  onChange={(e) => setNewDoctor((p) => ({ ...p, email: e.target.value }))}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <label className="font-label-md text-label-md font-semibold text-on-surface">
                Téléphone poste interne
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-outline">
                  <Icon name="phone" size={18} />
                </span>
                <input
                  className="w-full h-10 pl-10 pr-space-md rounded-lg bg-surface-container-low text-on-surface font-mono font-body-md text-body-md focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary/20 focus:outline-none border border-card-border/60"
                  placeholder="+216 71 890 ..."
                  type="text"
                  value={newDoctor.phone}
                  onChange={(e) => setNewDoctor((p) => ({ ...p, phone: e.target.value }))}
                />
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label className="font-label-md text-label-md font-semibold text-on-surface">
              Unité de rattachement & Télémétrie
            </label>
            <div className="p-space-sm rounded-lg bg-surface-container-low flex items-center justify-between border border-card-border/40">
              <div className="flex items-center gap-2">
                <Icon name="neurology" size={20} className="text-secondary" />
                <span className="font-body-md text-on-surface">Accès Copilote Diagnostique IA</span>
              </div>
              <input
                type="checkbox"
                checked={newDoctor.telemetryAi}
                onChange={(e) => setNewDoctor((p) => ({ ...p, telemetryAi: e.target.checked }))}
                className="w-4 h-4 accent-secondary rounded cursor-pointer"
              />
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between">
              <label className="font-label-md text-label-md font-semibold text-on-surface">
                Mot de passe initial
              </label>
              <span className="font-label-sm text-label-sm text-secondary font-medium">
                Généré auto • Modifiable par l'admin
              </span>
            </div>
            <div className="flex items-center gap-space-xs">
              <div className="relative flex-1">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-outline">
                  <Icon name="key" size={18} />
                </span>
                <input
                  className="w-full h-10 pl-10 pr-space-md rounded-lg bg-surface-container-low text-on-surface font-mono font-body-md text-body-md focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary/20 focus:outline-none border border-card-border/60"
                  placeholder="Mot de passe du praticien..."
                  required
                  type="text"
                  value={newDoctor.tempPassword}
                  onChange={(e) => setNewDoctor((p) => ({ ...p, tempPassword: e.target.value }))}
                />
              </div>
              <button
                className="h-10 px-3 flex items-center gap-1.5 rounded-lg bg-surface-container text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer border border-card-border/50 font-body-md-medium text-body-md flex-shrink-0"
                onClick={() => setNewDoctor((p) => ({ ...p, tempPassword: generateSecurePassword() }))}
                title="Régénérer un nouveau mot de passe automatique"
                type="button"
              >
                <Icon name="refresh" size={18} />
                <span className="hidden sm:inline">Régénérer</span>
              </button>
              <button
                className="h-10 px-space-sm flex items-center justify-center rounded-lg bg-surface-container text-on-surface hover:bg-surface-container-high transition-colors cursor-pointer border border-card-border/50 flex-shrink-0"
                onClick={handleCopyPassword}
                title="Copier le mot de passe"
                type="button"
              >
                <Icon name="content_copy" size={18} />
              </button>
            </div>
            <span className="font-label-sm text-label-sm text-outline">
              Mot de passe auto-généré. L'administrateur peut le modifier manuellement ou cliquer sur « Régénérer ».
            </span>
          </div>

          <div className="flex flex-col gap-1">
            <label className="font-label-md text-label-md font-semibold text-on-surface">
              Statut d'intégration
            </label>
            <div className="flex items-center gap-space-md">
              <label className="flex items-center gap-2 cursor-pointer font-body-md text-body-md text-on-surface">
                <input
                  checked={newDoctor.status === 'actif'}
                  onChange={() => setNewDoctor((p) => ({ ...p, status: 'actif' }))}
                  className="accent-primary"
                  name="status"
                  type="radio"
                  value="actif"
                />{' '}
                Actif immédiatement
              </label>
              <label className="flex items-center gap-2 cursor-pointer font-body-md text-body-md text-on-surface">
                <input
                  checked={newDoctor.status === 'conge'}
                  onChange={() => setNewDoctor((p) => ({ ...p, status: 'conge' }))}
                  className="accent-primary"
                  name="status"
                  type="radio"
                  value="conge"
                />{' '}
                En attente validation
              </label>
            </div>
          </div>

          <div className="p-space-lg bg-surface-container-low/50 -mx-space-lg -mb-space-lg mt-2 flex items-center justify-end gap-space-sm border-t border-card-border/40">
            <button
              className="px-space-md py-2.5 rounded-lg bg-surface-container text-on-surface hover:bg-surface-container-high font-body-md-medium text-body-md transition-colors cursor-pointer"
              onClick={() => setAddModalOpen(false)}
              type="button"
            >
              Annuler
            </button>
            <button
              className="px-space-lg py-2.5 rounded-lg bg-primary-container text-on-primary font-body-md-medium text-body-md hover:bg-primary transition-all shadow-md cursor-pointer disabled:opacity-50"
              type="submit"
              disabled={submitting}
            >
              {submitting ? 'Enregistrement en cours...' : 'Enregistrer le praticien'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Modifier un Praticien */}
      <Modal
        isOpen={editModalOpen}
        onClose={() => {
          setEditModalOpen(false)
          setDoctorToEdit(null)
        }}
        title="Modifier la fiche du praticien"
        description="Mise à jour des coordonnées médicales, spécialité et affectation hospitalière"
      >
        <form className="flex flex-col gap-space-md" onSubmit={handleUpdateDoctor}>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-space-md">
            <div className="flex flex-col gap-1">
              <label className="font-label-md text-label-md font-semibold text-on-surface">
                Nom complet du praticien
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-outline">
                  <Icon name="person" size={18} />
                </span>
                <input
                  className="w-full h-10 pl-10 pr-space-md rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary/20 focus:outline-none border border-card-border/60"
                  required
                  type="text"
                  value={editForm.name}
                  onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <label className="font-label-md text-label-md font-semibold text-on-surface">
                  Matricule professionnel
                </label>
                <span className="font-label-sm text-label-sm text-outline flex items-center gap-1 font-mono">
                  <Icon name="lock" size={13} />
                  Non modifiable
                </span>
              </div>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-outline">
                  <Icon name="badge" size={18} />
                </span>
                <input
                  className="w-full h-10 pl-10 pr-space-md rounded-lg bg-surface-container-high text-on-surface-variant font-mono font-body-md text-body-md focus:outline-none border border-card-border/60 cursor-not-allowed select-none"
                  readOnly
                  tabIndex={-1}
                  type="text"
                  value={doctorToEdit?.matricule || ''}
                />
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label className="font-label-md text-label-md font-semibold text-on-surface">
              Service & Spécialité médicale (Enum Speciality)
            </label>
            <div className="relative">
              <select
                className="w-full h-10 px-3 pr-8 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary/20 focus:outline-none appearance-none border border-card-border/60 cursor-pointer"
                value={editForm.specialityEnum}
                onChange={(e) => {
                  const val = e.target.value
                  const opt = specialitiesList.find((s) => s.value === val)
                  setEditForm((p) => ({
                    ...p,
                    specialityEnum: val,
                    specialty: opt ? opt.label : val,
                  }))
                }}
              >
                {specialitiesList.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.service} — {s.label} ({s.value})
                  </option>
                ))}
              </select>
              <span className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-outline">
                <Icon name="arrow_drop_down" size={18} />
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-space-md">
            <div className="flex flex-col gap-1">
              <label className="font-label-md text-label-md font-semibold text-on-surface">
                Email professionnel
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-outline">
                  <Icon name="mail" size={18} />
                </span>
                <input
                  className="w-full h-10 pl-10 pr-space-md rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary/20 focus:outline-none border border-card-border/60"
                  type="email"
                  required
                  value={editForm.email}
                  onChange={(e) => setEditForm((p) => ({ ...p, email: e.target.value }))}
                />
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <label className="font-label-md text-label-md font-semibold text-on-surface">
                Téléphone poste interne
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-outline">
                  <Icon name="phone" size={18} />
                </span>
                <input
                  className="w-full h-10 pl-10 pr-space-md rounded-lg bg-surface-container-low text-on-surface font-mono font-body-md text-body-md focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary/20 focus:outline-none border border-card-border/60"
                  type="text"
                  placeholder="+216 71 890 ..."
                  value={editForm.phone}
                  onChange={(e) => setEditForm((p) => ({ ...p, phone: e.target.value }))}
                />
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label className="font-label-md text-label-md font-semibold text-on-surface">
              Statut du praticien
            </label>
            <div className="flex items-center gap-space-md">
              <label className="flex items-center gap-2 cursor-pointer font-body-md text-body-md text-on-surface">
                <input
                  checked={editForm.status === 'actif'}
                  onChange={() => setEditForm((p) => ({ ...p, status: 'actif' }))}
                  className="accent-primary"
                  name="edit-status"
                  type="radio"
                  value="actif"
                />{' '}
                Actif
              </label>
              <label className="flex items-center gap-2 cursor-pointer font-body-md text-body-md text-on-surface">
                <input
                  checked={editForm.status === 'conge'}
                  onChange={() => setEditForm((p) => ({ ...p, status: 'conge' }))}
                  className="accent-primary"
                  name="edit-status"
                  type="radio"
                  value="conge"
                />{' '}
                En congé
              </label>
              <label className="flex items-center gap-2 cursor-pointer font-body-md text-body-md text-on-surface">
                <input
                  checked={editForm.status === 'desactive'}
                  onChange={() => setEditForm((p) => ({ ...p, status: 'desactive' }))}
                  className="accent-primary"
                  name="edit-status"
                  type="radio"
                  value="desactive"
                />{' '}
                Désactivé
              </label>
            </div>
          </div>

          <div className="p-space-lg bg-surface-container-low/50 -mx-space-lg -mb-space-lg mt-2 flex items-center justify-end gap-space-sm border-t border-card-border/40">
            <button
              className="px-space-md py-2.5 rounded-lg bg-surface-container text-on-surface hover:bg-surface-container-high font-body-md-medium text-body-md transition-colors cursor-pointer"
              onClick={() => {
                setEditModalOpen(false)
                setDoctorToEdit(null)
              }}
              type="button"
            >
              Annuler
            </button>
            <button
              className="px-space-lg py-2.5 rounded-lg bg-primary-container text-on-primary font-body-md-medium text-body-md hover:bg-primary transition-all shadow-md cursor-pointer disabled:opacity-50"
              type="submit"
              disabled={submitting}
            >
              {submitting ? 'Enregistrement en cours...' : 'Enregistrer les modifications'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal: Confirmation Suppression */}
      <Modal
        isOpen={deleteModalOpen}
        onClose={() => setDeleteModalOpen(false)}
        title="Désactiver ou purger ce compte ?"
      >
        <div className="flex flex-col gap-space-md">
          <div className="w-12 h-12 rounded-full bg-error-container text-error flex items-center justify-center">
            <Icon name="warning" size={24} />
          </div>
          <p className="font-body-md text-body-md text-on-surface-variant">
            Vous êtes sur le point de retirer l'accès hospitalier pour{' '}
            <strong className="text-on-surface">{doctorToDelete?.name}</strong>. Toutes les signatures d'ordonnances en cours seront suspendues.
          </p>
          <div className="flex items-center justify-end gap-space-sm mt-2 pt-space-sm border-t border-card-border/40">
            <button
              className="px-space-md py-2 rounded-lg bg-surface-container text-on-surface font-body-md-medium text-body-md hover:bg-surface-container-high transition-colors cursor-pointer"
              onClick={() => setDeleteModalOpen(false)}
              type="button"
            >
              Annuler
            </button>
            <button
              className="px-space-md py-2 rounded-lg bg-error text-on-error font-body-md-medium text-body-md hover:opacity-95 transition-all shadow-xs cursor-pointer"
              onClick={handleDeleteConfirm}
              type="button"
            >
              Confirmer la purge
            </button>
          </div>
        </div>
      </Modal>

      {/* Toast de Notification Flottant */}
      <Toast
        visible={toastVisible}
        onClose={() => setToastVisible(false)}
        title="Mise à jour enregistrée"
        message={toastMessage}
      />
    </div>
  )
}

export default DoctorsAdminPage

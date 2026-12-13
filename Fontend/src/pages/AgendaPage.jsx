import React, { useState, useEffect, useCallback, useMemo } from 'react'
import { Icon } from '../components/ui/Icon'
import { Modal } from '../components/ui/Modal'
import { Toast } from '../components/ui/Toast'
import { useProfile } from '@/hooks/useProfile'
import { apiFetch } from '@/lib/api'

// Helper date utilities
function getMonday(d) {
  const date = new Date(d)
  const day = date.getDay()
  const diff = date.getDate() - day + (day === 0 ? -6 : 1)
  const mon = new Date(date.setDate(diff))
  mon.setHours(0, 0, 0, 0)
  return mon
}

function addDays(date, days) {
  const result = new Date(date)
  result.setDate(result.getDate() + days)
  return result
}

function toYMD(date) {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function formatDayLabel(date) {
  const days = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam']
  return days[date.getDay()]
}

function formatFullDate(date) {
  return date.toLocaleDateString('fr-FR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  })
}

const pad2 = (n) => String(n).padStart(2, '0')
const hourOf = (hhmm) => parseInt(String(hhmm || '').split(':')[0], 10)
const minutesOf = (hhmm) => {
  const [h, m] = String(hhmm || '').split(':').map((x) => parseInt(x, 10))
  return Number.isFinite(h) ? h * 60 + (Number.isFinite(m) ? m : 0) : NaN
}

/** Une ligne par heure : 08:00 -> 18:00, élargie si un créneau commence avant ou finit après. */
function buildTimeRows(items) {
  let first = 8
  let last = 18
  for (const it of items) {
    const s = hourOf(it.heureDebut)
    const e = Math.ceil(minutesOf(it.heureFin) / 60)
    if (Number.isFinite(s)) first = Math.min(first, s)
    if (Number.isFinite(e)) last = Math.max(last, e)
  }
  const rows = []
  for (let h = first; h < last; h++) {
    rows.push({
      label: `${pad2(h)}:00`,
      startHour: h,
      endHour: h + 1,
      defaultStart: `${pad2(h)}:00`,
      defaultEnd: `${pad2(h)}:30`,
    })
  }
  return rows
}

/** Heure courante, rafraîchie toutes les 30 s (ligne rouge de l'agenda). */
function useNow(intervalMs = 30_000) {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])
  return now
}

// Badge du rapport rédigé par l'IA après la réservation (brouillon -> validé par le médecin).
const isRapportValide = (statut) => String(statut || '').toUpperCase().startsWith('VALID')
function RapportBadge({ slot, compact = false }) {
  if (!slot?.rapportId && !slot?.rapportStatut) return null
  const valide = isRapportValide(slot.rapportStatut)
  return (
    <span
      title={valide ? 'Rapport IA validé' : 'Rapport IA à valider'}
      className={`self-start inline-flex items-center gap-0.5 rounded-full font-label-sm font-bold uppercase tracking-wide ${
        compact ? 'px-1.5 py-0.5 text-[9px]' : 'px-2 py-0.5 text-[11px]'
      } ${valide ? 'bg-secondary-container text-on-secondary-container' : 'bg-tertiary-fixed text-on-tertiary-fixed-variant'}`}
    >
      <span className="material-symbols-outlined" style={{ fontSize: compact ? 11 : 13 }} aria-hidden="true">
        {valide ? 'verified' : 'auto_awesome'}
      </span>
      {valide ? 'Validé' : 'Brouillon IA'}
    </span>
  )
}

export function AgendaPage({ onNavigate }) {
  const { profile } = useProfile()
  const doctorId = profile?.id ?? 'me'

  const [viewMode, setViewMode] = useState('Semaine')
  // Date de référence de la vue (jour affiché, semaine ou mois qui le contient)
  const [anchor, setAnchor] = useState(() => {
    const d = new Date()
    d.setHours(0, 0, 0, 0)
    return d
  })

  // Loading & schedule data
  const [scheduleData, setScheduleData] = useState(null)
  const [loadingSchedule, setLoadingSchedule] = useState(true)

  // Toast
  const [toastMessage, setToastMessage] = useState('')
  const [toastTitle, setToastTitle] = useState("Mise à jour de l'agenda")
  const [toastVisible, setToastVisible] = useState(false)

  const triggerToast = (msg, title = "Mise à jour de l'agenda") => {
    setToastTitle(title)
    setToastMessage(msg)
    setToastVisible(true)
  }

  // Modals state
  const [unavailabilityModalOpen, setUnavailabilityModalOpen] = useState(false)
  const [quickAddModalOpen, setQuickAddModalOpen] = useState(false)
  const [quickAddType, setQuickAddType] = useState('RENDEZ_VOUS') // 'RENDEZ_VOUS' | 'INDISPONIBILITE'

  // Form for Unavailability Modal ("+ Ajouter une indisponibilité")
  const [unavailabilityForm, setUnavailabilityForm] = useState({
    startDate: toYMD(new Date()),
    endDate: toYMD(new Date()),
    startTime: '09:00',
    endTime: '12:00',
    recurrence: 'none',
    reason: 'Congé médical / Récupération',
    lieuExamen: '',
  })

  // Form for Quick Add Modal (Empty slot click)
  const [quickAddForm, setQuickAddForm] = useState({
    date: toYMD(new Date()),
    startTime: '08:00',
    endTime: '08:45',
    patientNom: '',
    patientAge: '',
    motif: '',
    lieuExamen: '',
    statut: 'CONFIRME',
    reason: 'Staff clinique & Commission médicale',
  })

  // Selected appointment details state
  // Créneau affiché dans le panneau de droite (null = aucun créneau cette semaine)
  const [selectedAppointment, setSelectedAppointment] = useState(null)

  // Active 5 days of current week (Lun -> Ven)
  // Colonnes de la grille horaire : 1 jour (Jour) ou lundi -> vendredi (Semaine)
  const weekDays = useMemo(() => {
    if (viewMode === 'Jour') return [anchor]
    const monday = getMonday(anchor)
    return [0, 1, 2, 3, 4].map((offset) => addDays(monday, offset))
  }, [anchor, viewMode])

  // Mois : semaines complètes (lundi -> dimanche) couvrant le mois de la date de référence
  const monthWeeks = useMemo(() => {
    const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1)
    const last = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0)
    const weeks = []
    for (let d = getMonday(first); d <= last; d = addDays(d, 7)) {
      weeks.push([0, 1, 2, 3, 4, 5, 6].map((o) => addDays(d, o)))
    }
    return weeks
  }, [anchor])

  // Période chargée depuis l'API et proposée par défaut pour une indisponibilité
  const periodStart =
    viewMode === 'Mois' ? new Date(anchor.getFullYear(), anchor.getMonth(), 1) : weekDays[0]
  const periodEnd =
    viewMode === 'Mois' ? new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0) : weekDays[weekDays.length - 1]
  const startDateStr = toYMD(viewMode === 'Mois' ? monthWeeks[0][0] : periodStart)
  const endDateStr = toYMD(viewMode === 'Mois' ? monthWeeks[monthWeeks.length - 1][6] : periodEnd)

  // Fetch combined doctor schedule (Indisponibilites + Patient Rendez-vous)
  const fetchSchedule = useCallback(async () => {
    setLoadingSchedule(true)
    try {
      const data = await apiFetch(
        `/api/medecins/${doctorId}/agenda?startDate=${startDateStr}&endDate=${endDateStr}`
      )
      setScheduleData(data)

      const slots = data?.items || data?.creneaux || []
      setSelectedAppointment((prev) => {
        if (slots.length === 0) return null
        const match = slots.find((c) => c.id === prev?.id)
        if (match) return formatSlotForInspector(match)
        const urgent = slots.find((c) => c.statut === 'URGENCE_IA')
        return formatSlotForInspector(urgent || slots[0])
      })
    } catch (err) {
      console.warn('Erreur lors du chargement de l\'agenda:', err)
    } finally {
      setLoadingSchedule(false)
    }
  }, [doctorId, startDateStr, endDateStr])

  useEffect(() => {
    fetchSchedule()
  }, [fetchSchedule])

  function formatSlotForInspector(slot) {
    const isAppointment = slot.type === 'RENDEZ_VOUS'
    const dateObj = new Date(slot.date + 'T00:00:00')
    const dateFormatted = formatFullDate(dateObj)

    return {
      id: slot.id,
      rendezVousId: slot.rendezVousId,
      indisponibiliteId: slot.indisponibiliteId,
      name: isAppointment
        ? slot.patientNom || slot.titre || 'Patient'
        : slot.titre || slot.motif || 'Indisponibilité Médecin',
      patientId: slot.patientId || null,
      age: slot.patientAge || null,
      dossier: slot.dossierNumero || null,
      blood: slot.bloodGroup || null,
      allergy: slot.allergy || null,
      time: `${dateFormatted}, ${slot.heureDebut} - ${slot.heureFin}`,
      room: slot.lieuExamen || null,
      status: formatStatusText(slot.statut, slot.type),
      rawStatut: slot.statut,
      type: slot.type,
      complaint: slot.motif ? `« ${slot.motif} »` : null,
      scoreGrace: slot.scoreGrace != null ? String(slot.scoreGrace) : null,
      pulse: slot.pulse || null,
      bp: slot.bp || null,
      spo2: slot.spo2 || null,
      photo: slot.patientPhoto || null,
      rapportId: slot.rapportId,
      rapportStatut: slot.rapportStatut,
    }
  }

  function formatStatusText(statut, type) {
    if (type !== 'RENDEZ_VOUS') return 'Indisponible / Réunion'
    switch (statut) {
      case 'CONFIRME':
        return 'Confirmé'
      case 'EN_ATTENTE':
        return 'En attente de confirmation'
      case 'URGENCE_IA':
        return 'Triage IA Urgence'
      case 'ANNULE':
        return 'Annulé'
      default:
        return 'Planifié'
    }
  }

  // Week navigation
  // Navigation : un jour, une semaine ou un mois selon la vue
  const shiftPeriod = (dir) => {
    setAnchor((prev) => {
      if (viewMode === 'Jour') return addDays(prev, dir)
      if (viewMode === 'Mois') return new Date(prev.getFullYear(), prev.getMonth() + dir, 1)
      return addDays(prev, 7 * dir)
    })
  }
  const handlePrevWeek = () => shiftPeriod(-1)
  const handleNextWeek = () => shiftPeriod(1)
  const handleToday = () => {
    const d = new Date()
    d.setHours(0, 0, 0, 0)
    setAnchor(d)
  }
  // Mois -> clic sur un jour : ouvre la vue Jour de cette date
  const openDay = (date) => {
    setAnchor(date)
    setViewMode('Jour')
  }

  const periodLabel =
    viewMode === 'Jour'
      ? anchor.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
      : viewMode === 'Mois'
      ? anchor.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })
      : `Semaine du ${weekDays[0].getDate()} au ${weekDays[4].getDate()} ${weekDays[4].toLocaleDateString('fr-FR', {
          month: 'long',
          year: 'numeric',
        })}`
  const periodNoun = viewMode === 'Jour' ? 'Jour' : viewMode === 'Mois' ? 'Mois' : 'Semaine'
  const gridColumns = { gridTemplateColumns: `4rem repeat(${weekDays.length}, minmax(0, 1fr))` }

  // Submit Unavailability Modal -> POST /api/medecins/{doctorId}/indisponibilites
  const handleUnavailabilitySubmit = async (e) => {
    e.preventDefault()
    try {
      await apiFetch(`/api/medecins/${doctorId}/indisponibilites`, {
        method: 'POST',
        body: JSON.stringify({
          startDate: unavailabilityForm.startDate,
          endDate: unavailabilityForm.endDate,
          startTime: unavailabilityForm.startTime,
          endTime: unavailabilityForm.endTime,
          reason: unavailabilityForm.reason,
          motif: unavailabilityForm.reason,
          titre: unavailabilityForm.reason,
          recurrence: unavailabilityForm.recurrence,
          lieuExamen: unavailabilityForm.lieuExamen,
        }),
      })
      setUnavailabilityModalOpen(false)
      triggerToast("Créneau d'indisponibilité enregistré et synchronisé avec le planning.")
      fetchSchedule()
    } catch (err) {
      triggerToast(err.message || 'Impossible d\'enregistrer l\'indisponibilité.', 'Erreur de blocage')
    }
  }

  // Delete Unavailability -> DELETE /api/medecins/indisponibilites/{id}
  const handleDeleteIndisponibilite = async () => {
    if (!selectedAppointment?.id) return
    try {
      await apiFetch(`/api/medecins/indisponibilites/${selectedAppointment.id}`, {
        method: 'DELETE',
      })
      triggerToast("Créneau d'indisponibilité supprimé et libéré.")
      fetchSchedule()
    } catch (err) {
      triggerToast(err.message || "Erreur lors de la suppression de l'indisponibilité.", 'Erreur')
    }
  }

  // Quick Add Slot Modal Handlers
  const openQuickAddForSlot = (dayDate, timeRow) => {
    const dayStr = toYMD(dayDate)
    setQuickAddForm({
      date: dayStr,
      startTime: timeRow.defaultStart,
      endTime: timeRow.defaultEnd,
      patientNom: '',
      patientAge: '',
      motif: '',
      lieuExamen: '',
      statut: 'CONFIRME',
      reason: 'Staff clinique & Commission médicale',
    })
    setQuickAddModalOpen(true)
  }

  const handleQuickAddSubmit = async (e) => {
    e.preventDefault()
    try {
      if (quickAddType === 'RENDEZ_VOUS') {
        await apiFetch(`/api/medecins/${doctorId}/rendez-vous`, {
          method: 'POST',
          body: JSON.stringify({
            date: quickAddForm.date,
            heureDebut: quickAddForm.startTime,
            heureFin: quickAddForm.endTime,
            patientNom: quickAddForm.patientNom?.trim() || 'Patient Externe',
            patientAge: quickAddForm.patientAge,
            motif: quickAddForm.motif,
            lieuExamen: quickAddForm.lieuExamen,
            statut: quickAddForm.statut,
          }),
        })
        triggerToast('Nouveau rendez-vous patient créé et synchronisé sur votre agenda.')
      } else {
        await apiFetch(`/api/medecins/${doctorId}/indisponibilites`, {
          method: 'POST',
          body: JSON.stringify({
            startDate: quickAddForm.date,
            endDate: quickAddForm.date,
            startTime: quickAddForm.startTime,
            endTime: quickAddForm.endTime,
            reason: quickAddForm.reason,
            motif: quickAddForm.reason,
            titre: quickAddForm.reason,
            recurrence: 'none',
            lieuExamen: quickAddForm.lieuExamen,
          }),
        })
        triggerToast("Créneau d'indisponibilité bloqué avec succès.")
      }
      setQuickAddModalOpen(false)
      fetchSchedule()
    } catch (err) {
      triggerToast(err.message || 'Erreur lors de la création du créneau.', 'Erreur')
    }
  }

  // Right-hand Panel Appointment Actions
  const handleConfirmAppointment = async () => {
    if (!selectedAppointment?.id) return
    try {
      await apiFetch(`/api/medecins/rendez-vous/${selectedAppointment.id}/statut`, {
        method: 'PATCH',
        body: JSON.stringify({ statut: 'CONFIRME' }),
      })
      setSelectedAppointment((prev) => ({
        ...prev,
        status: 'Confirmé',
        rawStatut: 'CONFIRME',
      }))
      triggerToast('Rendez-vous confirmé.')
      fetchSchedule()
    } catch (err) {
      triggerToast(err.message || 'Erreur lors de la confirmation.', 'Erreur')
    }
  }

  const handleCancelAppointment = async () => {
    if (!selectedAppointment?.id) return
    try {
      await apiFetch(`/api/medecins/rendez-vous/${selectedAppointment.id}/statut`, {
        method: 'PATCH',
        body: JSON.stringify({ statut: 'ANNULE' }),
      })
      triggerToast('Rendez-vous annulé.')
      fetchSchedule()
    } catch (err) {
      triggerToast(err.message || 'Erreur lors de l\'annulation.', 'Erreur')
    }
  }

  // Dynamic calculations from backend scheduleData
  const activeItems = scheduleData?.items || scheduleData?.creneaux || []
  const confirmeCount = scheduleData?.confirmeCount ?? activeItems.filter((i) => i.statut === 'CONFIRME').length
  const enAttenteCount = scheduleData?.enAttenteCount ?? activeItems.filter((i) => i.statut === 'EN_ATTENTE').length
  const urgenceIaCount = scheduleData?.urgenceIaCount ?? activeItems.filter((i) => i.statut === 'URGENCE_IA').length
  const indisponibleCount =
    scheduleData?.indisponibleCount ??
    activeItems.filter((i) => i.statut === 'INDISPONIBLE' || i.type !== 'RENDEZ_VOUS').length
  const tauxOccupation = scheduleData?.tauxOccupation ?? 0
  const timeRows = useMemo(() => buildTimeRows(activeItems), [activeItems])
  const now = useNow()

  // Check if today matches a day in current week
  const today = new Date()
  today.setHours(0, 0, 0, 0)

  // Service Name display
  const specialtyTitle = profile?.specialite
    ? `Service ${String(profile.specialite).replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase())}`
    : 'Mon service'

  const isAppointment = selectedAppointment?.type === 'RENDEZ_VOUS'
  const hasVitals = !!(
    selectedAppointment &&
    (selectedAppointment.scoreGrace || selectedAppointment.pulse || selectedAppointment.bp || selectedAppointment.spo2)
  )

  // Ligne rouge « maintenant » : seulement si aujourd'hui est affiché et l'heure dans la plage de l'agenda
  const nowMinutes = now.getHours() * 60 + now.getMinutes()
  const showNowLine =
    weekDays.some((d) => d.getTime() === today.getTime()) &&
    timeRows.length > 0 &&
    nowMinutes >= timeRows[0].startHour * 60 &&
    nowMinutes < timeRows[timeRows.length - 1].endHour * 60
  const nowLabel = `${pad2(now.getHours())}:${pad2(now.getMinutes())}`

  // Vue Mois : une case par jour avec ses créneaux (clic sur un créneau = détails, sur le jour = vue Jour)
  const STATUS_DOT = {
    CONFIRME: 'bg-secondary',
    EN_ATTENTE: 'bg-tertiary',
    URGENCE_IA: 'bg-error',
    ANNULE: 'bg-outline',
  }
  const renderMonth = () => (
    <div className="min-w-[720px]">
      <div className="grid grid-cols-7 gap-1.5 mb-1.5">
        {['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map((d) => (
          <div key={d} className="text-center font-label-md text-label-md uppercase tracking-wider text-outline font-semibold py-1">
            {d}
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-1.5">
        {monthWeeks.map((week) => (
          <div key={toYMD(week[0])} className="grid grid-cols-7 gap-1.5">
            {week.map((day) => {
              const dateStr = toYMD(day)
              const inMonth = day.getMonth() === anchor.getMonth()
              const isToday = day.getTime() === today.getTime()
              const dayItems = activeItems
                .filter((c) => c.date === dateStr)
                .sort((a, b) => minutesOf(a.heureDebut) - minutesOf(b.heureDebut))
              return (
                <div
                  key={dateStr}
                  className={`min-h-[96px] rounded-lg border p-1.5 flex flex-col gap-1 ${
                    isToday ? 'border-primary/50 bg-primary-fixed/20' : 'border-card-border/50 bg-surface-container-low/40'
                  } ${inMonth ? '' : 'opacity-45'}`}
                >
                  <button
                    type="button"
                    title="Voir cette journée"
                    className={`self-start px-1.5 rounded font-label-md text-label-md cursor-pointer hover:bg-surface-container ${
                      isToday ? 'text-primary font-bold' : 'text-on-surface font-semibold'
                    }`}
                    onClick={() => openDay(day)}
                  >
                    {day.getDate()}
                  </button>
                  {dayItems.slice(0, 3).map((c) => {
                    const indispo = c.type !== 'RENDEZ_VOUS'
                    return (
                      <button
                        key={c.id}
                        type="button"
                        className={`w-full text-left rounded px-1.5 py-0.5 text-[11px] leading-tight truncate cursor-pointer flex items-center gap-1 ${
                          selectedAppointment?.id === c.id ? 'ring-1 ring-primary' : ''
                        } ${indispo ? 'bg-surface-container-high text-on-surface-variant' : 'bg-surface-container-lowest text-on-surface hover:bg-surface-container'}`}
                        onClick={() => setSelectedAppointment(formatSlotForInspector(c))}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${indispo ? 'bg-outline' : STATUS_DOT[c.statut] || 'bg-secondary'}`}
                        />
                        <span className="font-semibold">{c.heureDebut}</span>
                        <span className="truncate">{c.patientNom || c.titre || c.motif}</span>
                      </button>
                    )
                  })}
                  {dayItems.length > 3 && (
                    <button
                      type="button"
                      className="text-left px-1.5 text-[11px] text-primary font-semibold cursor-pointer hover:underline"
                      onClick={() => openDay(day)}
                    >
                      + {dayItems.length - 3} autre(s)
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )

  // Carte d'un créneau dans la grille
  const renderSlot = (slot) => {
    const isSelected = selectedAppointment?.id === slot.id
    const isUrgence = slot.statut === 'URGENCE_IA'
    const isIndispo = slot.type !== 'RENDEZ_VOUS'
    const isPending = slot.statut === 'EN_ATTENTE'

    // Render Unavailability / Meeting / Garde
    if (isIndispo) {
      const iconName =
        slot.type === 'GARDE'
          ? 'local_hospital'
          : slot.type === 'REUNION'
          ? 'groups'
          : 'school'
      return (
        <div
          key={slot.id}
          className={`rounded-lg p-2 flex flex-col justify-between text-on-surface-variant border transition-all cursor-pointer ${
            isSelected
              ? 'ring-2 ring-primary border-primary shadow-sm'
              : 'border-card-border/50 hover:shadow-xs'
          }`}
          style={{
            background:
              'repeating-linear-gradient(45deg, #f2f4f6, #f2f4f6 6px, #e6e8ea 6px, #e6e8ea 12px)',
          }}
          onClick={() => setSelectedAppointment(formatSlotForInspector(slot))}
        >
          <div className="flex items-center justify-between">
            <span className="font-label-sm text-label-sm font-semibold text-outline">
              {slot.heureDebut} - {slot.heureFin}
            </span>
            <Icon name={iconName} size={14} className="text-outline" />
          </div>
          <p className="font-body-md-medium text-body-md-medium text-on-surface truncate font-semibold">
            {slot.titre || slot.motif}
          </p>
          <span className="font-label-sm text-label-sm text-outline truncate">
            {slot.lieuExamen || slot.motif}
          </span>
        </div>
      )
    }

    // Render Urgent IA Slot
    if (isUrgence) {
      return (
        <div
          key={slot.id}
          className={`bg-error-container text-on-error-container rounded-lg p-2 flex flex-col justify-between shadow-md cursor-pointer transition-all ${
            isSelected ? 'ring-2 ring-error scale-[1.02]' : 'hover:scale-[1.01]'
          }`}
          onClick={() => setSelectedAppointment(formatSlotForInspector(slot))}
        >
          <div className="flex items-center justify-between">
            <span className="font-label-sm text-label-sm font-bold text-error flex items-center gap-1">
              <Icon name="warning" size={14} /> {slot.heureDebut} - {slot.heureFin}
            </span>
            <span className="px-1.5 py-0.5 rounded-full bg-error text-on-error font-label-sm text-[9px] font-bold uppercase tracking-wider">
              Urgence IA
            </span>
          </div>
          <p className="font-body-md-medium text-body-md-medium font-bold text-on-surface truncate">
            {slot.patientNom || slot.titre}{slot.patientAge ? ` (${slot.patientAge})` : ''}
          </p>
          <span className="font-label-sm text-label-sm text-error font-medium truncate">
            {slot.motif}
          </span>
          <RapportBadge slot={slot} compact />
        </div>
      )
    }

    // Render Pending Confirmation Slot
    if (isPending) {
      return (
        <div
          key={slot.id}
          className={`bg-tertiary-fixed/30 rounded-lg p-2 flex flex-col justify-between hover:shadow-xs transition-all cursor-pointer border ${
            isSelected
              ? 'ring-2 ring-tertiary border-tertiary shadow-sm'
              : 'border-tertiary/20'
          }`}
          onClick={() => setSelectedAppointment(formatSlotForInspector(slot))}
        >
          <div className="flex items-center justify-between">
            <span className="font-label-sm text-label-sm font-semibold text-tertiary">
              {slot.heureDebut} - {slot.heureFin}
            </span>
            <span className="w-2 h-2 rounded-full bg-tertiary animate-pulse"></span>
          </div>
          <p className="font-body-md-medium text-body-md-medium text-on-surface truncate font-semibold">
            {slot.patientNom || slot.titre}
          </p>
          <span className="font-label-sm text-label-sm text-on-surface-variant truncate">
            {slot.motif}
          </span>
          <RapportBadge slot={slot} compact />
        </div>
      )
    }

    // Render Standard Confirmed Slot
    return (
      <div
        key={slot.id}
        className={`bg-surface-container-low rounded-lg p-2 flex flex-col justify-between hover:shadow-xs transition-all cursor-pointer border ${
          isSelected
            ? 'ring-2 ring-secondary border-secondary shadow-sm'
            : 'border-card-border/40'
        }`}
        onClick={() => setSelectedAppointment(formatSlotForInspector(slot))}
      >
        <div className="flex items-center justify-between">
          <span className="font-label-sm text-label-sm font-semibold text-secondary">
            {slot.heureDebut} - {slot.heureFin}
          </span>
          <span className="w-2 h-2 rounded-full bg-secondary"></span>
        </div>
        <p className="font-body-md-medium text-body-md-medium text-on-surface truncate font-semibold">
          {slot.patientNom || slot.titre}
        </p>
        <span className="font-label-sm text-label-sm text-on-surface-variant truncate">
          {slot.motif}
        </span>
        <RapportBadge slot={slot} compact />
      </div>
    )
  }

  return (
    <div className="flex flex-col w-full pb-12">
      {/* Top Action Bar & Time Range Navigator */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-space-md mb-space-lg">
        <div className="flex flex-col">
          <div className="flex items-center gap-space-xs text-outline font-label-md uppercase tracking-wider mb-1">
            <span>{specialtyTitle}</span>
            <span>•</span>
            <span className="text-secondary font-semibold flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-secondary"></span>
              Synchronisation en temps réel
            </span>
          </div>
          <h1 className="font-headline-lg text-headline-lg text-on-surface tracking-tight font-semibold">
            Mon Emploi du Temps & Consultations
          </h1>
        </div>

        {/* Controls: View switcher, Week selector, and Action CTA */}
        <div className="flex flex-wrap items-center gap-space-sm">
          {/* View mode switch */}
          <div className="inline-flex p-1 rounded-lg bg-surface-container-high shadow-inner">
            {['Jour', 'Semaine', 'Mois'].map((mode) => (
              <button
                key={mode}
                type="button"
                className={`px-space-md py-1.5 rounded font-label-md text-label-md transition-colors cursor-pointer ${
                  viewMode === mode
                    ? 'bg-surface-container-lowest text-primary shadow-xs font-semibold'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
                onClick={() => setViewMode(mode)}
              >
                {mode}
              </button>
            ))}
          </div>

          {/* Date Range Controls */}
          <div className="flex items-center bg-surface-container-lowest px-space-sm py-1 rounded-lg shadow-xs border border-card-border/60">
            <button
              aria-label={`${periodNoun} précédent${viewMode === 'Semaine' ? 'e' : ''}`}
              className="p-1 rounded text-outline hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
              type="button"
              onClick={handlePrevWeek}
            >
              <Icon name="chevron_left" size={20} />
            </button>
            <div className="flex items-center gap-space-xs px-space-sm">
              <Icon name="calendar_today" size={18} className="text-outline" />
              <span className="font-body-md-medium text-body-md-medium text-on-surface whitespace-nowrap">
                <span className="capitalize">{periodLabel}</span>
              </span>
            </div>
            <button
              aria-label={`${periodNoun} suivant${viewMode === 'Semaine' ? 'e' : ''}`}
              className="p-1 rounded text-outline hover:text-on-surface hover:bg-surface-container transition-colors cursor-pointer"
              type="button"
              onClick={handleNextWeek}
            >
              <Icon name="chevron_right" size={20} />
            </button>
          </div>

          <button
            className="px-space-md py-2 rounded-lg bg-surface-container-high text-on-surface hover:bg-surface-container-highest transition-colors font-label-md text-label-md cursor-pointer font-medium"
            type="button"
            onClick={handleToday}
          >
            Aujourd'hui
          </button>

          {/* Unavailability CTA */}
          <button
            className="flex items-center gap-space-xs px-space-md py-2 rounded-lg bg-surface-container-lowest text-primary font-body-md-medium text-body-md-medium shadow-xs hover:bg-primary-fixed/30 hover:text-on-primary-fixed-variant transition-all border border-card-border/60 cursor-pointer"
            type="button"
            onClick={() => {
              setUnavailabilityForm((p) => ({
                ...p,
                startDate: toYMD(periodStart),
                endDate: toYMD(periodEnd),
              }))
              setUnavailabilityModalOpen(true)
            }}
          >
            <Icon name="event_busy" size={18} />
            <span>+ Ajouter une indisponibilité</span>
          </button>
        </div>
      </div>

      {/* Legend & Overview Indicators */}
      <div className="flex flex-wrap items-center justify-between gap-space-sm bg-surface-container-lowest p-space-md rounded-xl shadow-card border border-card-border/60 mb-space-lg">
        <div className="flex flex-wrap items-center gap-space-md">
          <span className="font-label-md text-label-md uppercase tracking-wider text-outline font-semibold">
            Statuts des séances :
          </span>
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-full bg-secondary"></span>
            <span className="font-label-md text-label-md text-on-surface">
              Confirmé ({confirmeCount})
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-full bg-tertiary"></span>
            <span className="font-label-md text-label-md text-on-surface">
              En attente ({enAttenteCount})
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-full bg-error"></span>
            <span className="font-label-md text-label-md text-on-surface font-semibold">
              Triage IA Urgence ({urgenceIaCount})
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span
              className="w-3 h-3 rounded bg-surface-container-high border border-card-border/60"
              style={{
                backgroundImage:
                  'repeating-linear-gradient(45deg, #d8dadc, #d8dadc 3px, #e6e8ea 3px, #e6e8ea 6px)',
              }}
            ></span>
            <span className="font-label-md text-label-md text-outline">
              Indisponible / Réunion ({indisponibleCount})
            </span>
          </div>
        </div>

        <div className="flex items-center gap-space-md text-outline font-label-sm text-label-sm">
          <span>
            Taux d'occupation :{' '}
            <strong className="text-on-surface font-semibold">{tauxOccupation}%</strong>
          </span>
        </div>
      </div>

      {/* Main Grid Workspace: Calendar Area (Left 8 cols) + Contextual Inspector (Right 4 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-space-lg items-start">
        {/* Calendar Workspace (Left) */}
        <div className="xl:col-span-8 bg-surface-container-lowest rounded-xl shadow-card border border-card-border/60 p-space-md overflow-x-auto">
          {viewMode === 'Mois' ? (
            renderMonth()
          ) : (
          <div className={viewMode === 'Semaine' ? 'min-w-[720px]' : ''}>
            {/* Days Header Row */}
            <div
              className="grid gap-2 pb-space-sm mb-space-sm bg-surface-container-low/50 rounded-lg p-2 border border-card-border/40"
              style={gridColumns}
            >
              <div className="w-16 text-center font-label-md text-label-md uppercase tracking-wider text-outline flex items-center justify-center font-semibold">
                Heure
              </div>
              {weekDays.map((dayDate) => {
                const isCurrentToday = dayDate.getTime() === today.getTime()
                return (
                  <div
                    key={toYMD(dayDate)}
                    className={`text-center py-1 rounded-md transition-colors ${
                      isCurrentToday ? 'bg-primary-fixed/40 border border-primary/20' : ''
                    }`}
                  >
                    <span
                      className={`block font-label-md text-label-md ${
                        isCurrentToday ? 'text-primary font-bold' : 'text-outline'
                      }`}
                    >
                      {viewMode === 'Jour'
                        ? dayDate.toLocaleDateString('fr-FR', { weekday: 'long' })
                        : formatDayLabel(dayDate)}
                      {isCurrentToday ? " (Aujourd'hui)" : ''}
                    </span>
                    <span
                      className={`font-headline-sm text-headline-sm font-semibold ${
                        isCurrentToday ? 'text-primary font-bold' : 'text-on-surface'
                      }`}
                    >
                      {dayDate.getDate()}
                    </span>
                  </div>
                )
              })}
            </div>

            {/* Weekly Time Grid */}
            <div className="relative flex flex-col gap-2.5">
              {/* Time Slots Rows */}
              {timeRows.map((row) => (
                <div key={row.label} className="relative grid gap-2 min-h-[58px] items-stretch" style={gridColumns}>
                  {showNowLine && Math.floor(nowMinutes / 60) === row.startHour && (
                    <div
                      className="absolute left-0 right-0 z-30 pointer-events-none flex items-center -translate-y-1/2"
                      style={{ top: `${((nowMinutes % 60) / 60) * 100}%` }}
                      aria-label={`Heure actuelle ${nowLabel}`}
                    >
                      <div className="w-16 text-right pr-2 font-label-sm text-label-sm text-error font-bold bg-surface-container-lowest/80">
                        {nowLabel}
                      </div>
                      <div className="flex-1 h-0.5 bg-error/70 relative">
                        <span className="absolute -left-1 -top-1 w-2.5 h-2.5 rounded-full bg-error"></span>
                      </div>
                    </div>
                  )}
                  <div className="w-16 font-label-sm text-label-sm text-outline flex items-start justify-center pt-1 font-semibold">
                    {row.label}
                  </div>

                  {/* 5 Day Cells for this Hour Row */}
                  {weekDays.map((dayDate) => {
                    const dateStr = toYMD(dayDate)

                    const itemsForDay = activeItems.filter((c) => c.date === dateStr)

                    const slots = itemsForDay.filter((c) => {
                      const h = hourOf(c.heureDebut)
                      return h >= row.startHour && h < row.endHour
                    })

                    if (slots.length === 0) {
                      // Empty available slot
                      return (
                        <button
                          key={`${dateStr}-${row.label}`}
                          type="button"
                          title="Réserver ou bloquer ce créneau"
                          className="bg-surface-container-low/40 rounded-lg p-1.5 flex items-center justify-center text-outline font-label-sm hover:bg-surface-container-low cursor-pointer border border-dashed border-card-border/60 transition-colors group"
                          onClick={() => openQuickAddForSlot(dayDate, row)}
                        >
                          <Icon
                            name="add"
                            size={18}
                            className="group-hover:scale-125 transition-transform"
                          />
                        </button>
                      )
                    }

                    return (
                      <div key={`${dateStr}-${row.label}`} className="flex flex-col gap-1">
                        {slots.map(renderSlot)}
                      </div>
                    )
                  })}
                </div>
              ))}
            </div>
          </div>
          )}
        </div>

        {/* 4-Column Contextual Side Inspector (Right) */}
        {!selectedAppointment ? (
          <div className="xl:col-span-4 bg-surface-container-lowest rounded-xl shadow-card border border-card-border/60 p-space-lg flex flex-col items-center text-center gap-space-sm">
            <Icon name="event_available" size={36} className="text-outline" />
            <h2 className="font-headline-sm text-headline-sm text-on-surface font-semibold">
              {loadingSchedule ? 'Chargement de l\'agenda…' : 'Aucun créneau cette semaine'}
            </h2>
            <p className="font-body-md text-body-md text-outline">
              Les rendez-vous réservés par les patients et vos indisponibilités apparaîtront ici.
              Cliquez sur « + » dans la grille pour ajouter un créneau.
            </p>
          </div>
        ) : (
        <div className="xl:col-span-4 bg-surface-container-lowest rounded-xl shadow-card border border-card-border/60 p-space-lg flex flex-col gap-space-lg">
          {/* Panel Header */}
          <div className="flex items-center justify-between pb-space-sm bg-surface-container-low/30 -mx-space-lg px-space-lg -mt-space-lg pt-space-lg rounded-t-xl border-b border-card-border/40">
            <div className="flex items-center gap-space-xs">
              <Icon
                name={isAppointment ? 'event_note' : 'event_busy'}
                size={22}
                className={isAppointment ? 'text-primary' : 'text-outline'}
              />
              <h2 className="font-headline-sm text-headline-sm text-on-surface tracking-tight font-semibold">
                {isAppointment ? 'Détails du Rendez-vous' : "Détails de l'Indisponibilité"}
              </h2>
            </div>
            {isAppointment ? (
              selectedAppointment.rawStatut === 'URGENCE_IA' ? (
                <span className="px-2 py-0.5 rounded-full bg-error-container text-error font-label-sm text-label-sm font-bold flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-error animate-ping"></span>
                  En cours / Prioritaire
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded-full bg-secondary-container/40 text-on-secondary-container font-label-sm text-label-sm font-semibold">
                  {selectedAppointment.status}
                </span>
              )
            ) : (
              <span className="px-2 py-0.5 rounded-full bg-surface-container-high text-on-surface-variant font-label-sm text-label-sm font-semibold">
                Créneau Bloqué
              </span>
            )}
          </div>

          {/* Identity Pod (Patient or Unavailability) */}
          {isAppointment ? (
            <div className="flex items-start gap-space-md p-space-md rounded-xl bg-surface-container-low border border-card-border/40">
              {selectedAppointment.photo ? (
                <img
                  className="w-14 h-14 rounded-full object-cover shadow-sm ring-2 ring-surface-container-lowest flex-shrink-0"
                  alt={selectedAppointment.name}
                  src={selectedAppointment.photo}
                />
              ) : (
                <div className="w-14 h-14 rounded-full bg-primary-fixed text-on-primary-fixed flex items-center justify-center font-semibold flex-shrink-0">
                  {String(selectedAppointment.name || '?')
                    .split(/\s+/)
                    .map((w) => w[0])
                    .slice(0, 2)
                    .join('')
                    .toUpperCase()}
                </div>
              )}
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-1 flex-wrap">
                  <h3 className="font-headline-sm text-headline-sm text-on-surface truncate font-semibold">
                    {selectedAppointment.name}
                  </h3>
                  {selectedAppointment.age && (
                    <span className="font-label-sm text-label-sm text-outline font-mono">
                      {selectedAppointment.age}
                    </span>
                  )}
                </div>
                <p className="font-body-md text-body-md text-outline truncate">
                  {selectedAppointment.dossier ? (
                    <>
                      N° Dossier :{' '}
                      <span className="font-mono text-on-surface font-semibold">{selectedAppointment.dossier}</span>
                    </>
                  ) : selectedAppointment.patientId ? (
                    'Dossier médical non encore renseigné'
                  ) : (
                    'Patient sans compte (saisi manuellement)'
                  )}
                </p>
                {(selectedAppointment.blood || selectedAppointment.allergy) && (
                  <div className="flex items-center gap-2 mt-1 flex-wrap">
                    {selectedAppointment.blood && (
                      <span className="px-2 py-0.5 rounded bg-surface-container-high text-on-surface font-label-sm text-[11px] font-semibold">
                        Groupe {selectedAppointment.blood}
                      </span>
                    )}
                    {selectedAppointment.allergy && (
                      <span className="px-2 py-0.5 rounded bg-error-container text-error font-label-sm text-[11px] font-bold">
                        Allergie : {selectedAppointment.allergy}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="p-space-md rounded-xl bg-surface-container-low border border-card-border/40 flex items-center gap-space-md">
              <div className="w-12 h-12 rounded-lg bg-surface-container-high flex items-center justify-center text-outline">
                <Icon name="event_busy" size={26} />
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="font-headline-sm text-headline-sm text-on-surface font-semibold truncate">
                  {selectedAppointment.name}
                </h3>
                <p className="font-label-md text-label-md text-outline">
                  Indisponibilité médecin enregistrée
                </p>
              </div>
            </div>
          )}

          {/* Timing & Logistics Card */}
          <div className="space-y-space-xs">
            <div className="flex items-center justify-between p-space-sm rounded-lg bg-surface-container-low/60 border border-card-border/30">
              <div className="flex items-center gap-space-xs text-on-surface-variant font-body-md text-body-md">
                <Icon name="schedule" size={20} className="text-primary" />
                <span>Date & Heure :</span>
              </div>
              <span className="font-body-md-medium text-body-md-medium text-on-surface font-semibold">
                {selectedAppointment.time}
              </span>
            </div>

            <div className="flex items-center justify-between p-space-sm rounded-lg bg-surface-container-low/60 border border-card-border/30">
              <div className="flex items-center gap-space-xs text-on-surface-variant font-body-md text-body-md">
                <Icon name="meeting_room" size={20} className="text-outline" />
                <span>Lieu / Salle :</span>
              </div>
              <span className="font-body-md-medium text-body-md-medium text-on-surface">
                {selectedAppointment.room || '—'}
              </span>
            </div>

            <div className="flex items-center justify-between p-space-sm rounded-lg bg-surface-container-low/60 border border-card-border/30">
              <div className="flex items-center gap-space-xs text-on-surface-variant font-body-md text-body-md">
                <Icon name="flag" size={20} className="text-outline" />
                <span>Statut :</span>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-tertiary-fixed/40 text-on-tertiary-fixed-variant font-label-md text-label-md font-semibold">
                {selectedAppointment.status}
              </span>
            </div>
          </div>

          {/* Chief Complaint / Reason */}
          <div className="p-space-md rounded-xl bg-surface-container-low flex flex-col gap-1 border border-card-border/40">
            <span className="font-label-md text-label-md uppercase tracking-wider text-outline font-semibold">
              {isAppointment ? "Motif d'admission" : 'Motif de blocage'}
            </span>
            <p className="font-body-md-medium text-body-md-medium text-on-surface italic">
              {selectedAppointment.complaint || 'Aucun motif renseigné'}
            </p>
          </div>

          {/* Constantes saisies pour ce rendez-vous (affichées seulement si renseignées) */}
          {isAppointment ? (
            hasVitals && (
              <div className="p-space-md rounded-xl bg-surface-container-low border border-card-border/40 flex flex-col gap-space-sm">
                <div className="flex items-center gap-space-xs text-secondary">
                  <Icon name="monitor_heart" size={20} />
                  <span className="font-label-md text-label-md font-bold tracking-wide">Constantes</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    ['Score GRACE', selectedAppointment.scoreGrace],
                    ['Pouls', selectedAppointment.pulse && `${selectedAppointment.pulse} bpm`],
                    ['Tension', selectedAppointment.bp],
                    ['SpO2', selectedAppointment.spo2],
                  ]
                    .filter(([, v]) => v)
                    .map(([label, v]) => (
                      <div key={label} className="bg-surface-container-lowest/80 p-2 rounded-lg text-center border border-card-border/40">
                        <span className="font-label-sm text-label-sm text-outline block">{label}</span>
                        <span className="font-headline-sm text-headline-sm text-on-surface font-mono font-bold">{v}</span>
                      </div>
                    ))}
                </div>
              </div>
            )
          ) : (
            <div className="p-space-md rounded-xl bg-surface-container-high/40 border border-card-border/40 flex items-start gap-space-sm text-on-surface-variant font-label-sm">
              <Icon name="info" size={20} className="text-secondary flex-shrink-0 mt-0.5" />
              <span>
                Ce créneau a été bloqué par le médecin. Le système empêche toute réservation de
                patient sur cet horaire pour éviter les conflits.
              </span>
            </div>
          )}

          {/* Clinical or Unavailability Workflow Actions */}
          <div className="flex flex-col gap-space-sm pt-2">
            {isAppointment ? (
              <>
                <button
                  className="w-full h-11 flex items-center justify-center gap-space-xs rounded-lg bg-secondary text-on-secondary font-body-md-medium text-body-md-medium shadow-sm hover:brightness-110 active:scale-[0.99] transition-all cursor-pointer"
                  type="button"
                  onClick={handleConfirmAppointment}
                >
                  <Icon name="check_circle" size={20} />
                  <span>Confirmer le rendez-vous</span>
                </button>

                <div className="grid grid-cols-2 gap-space-sm">
                  <button
                    className="h-10 flex items-center justify-center gap-1 rounded-lg bg-surface-container-high text-on-surface hover:bg-surface-container-highest font-body-md-medium text-body-md-medium transition-colors cursor-pointer"
                    type="button"
                    onClick={() => {
                      setUnavailabilityForm((p) => ({
                        ...p,
                        startDate: toYMD(periodStart),
                        endDate: toYMD(periodEnd),
                      }))
                      setUnavailabilityModalOpen(true)
                    }}
                  >
                    <Icon name="update" size={18} />
                    <span>Reprogrammer</span>
                  </button>
                  <button
                    className="h-10 flex items-center justify-center gap-1 rounded-lg bg-error-container text-on-error-container hover:bg-error-container/80 font-body-md-medium text-body-md-medium transition-colors cursor-pointer"
                    type="button"
                    onClick={handleCancelAppointment}
                  >
                    <Icon name="cancel" size={18} />
                    <span>Annuler / Dériver</span>
                  </button>
                </div>

                {(selectedAppointment.rapportId || selectedAppointment.rapportStatut) && (
                  <button
                    className="w-full h-10 flex items-center justify-between gap-2 px-3 rounded-lg bg-primary-fixed/60 hover:bg-primary-fixed text-on-primary-fixed font-body-md-medium text-body-md-medium transition-colors cursor-pointer border border-primary/20"
                    type="button"
                    onClick={() =>
                      onNavigate(
                        `/ai-report?rdv=${encodeURIComponent(selectedAppointment.rendezVousId ?? selectedAppointment.id)}`
                      )
                    }
                  >
                    <span className="flex items-center gap-1.5">
                      <Icon name="description" size={18} /> Rapport IA
                    </span>
                    <RapportBadge slot={selectedAppointment} />
                  </button>
                )}

                {selectedAppointment.patientId && (
                  <button
                    className="inline-flex items-center justify-center gap-1.5 text-primary hover:text-on-primary-fixed-variant font-body-md-medium text-body-md-medium py-1 transition-colors cursor-pointer"
                    type="button"
                    onClick={() => onNavigate(`/patient?id=${encodeURIComponent(selectedAppointment.patientId)}`)}
                  >
                    <span>Ouvrir le dossier médical complet</span>
                    <Icon name="arrow_forward" size={18} />
                  </button>
                )}
              </>
            ) : (
              <button
                className="w-full h-11 flex items-center justify-center gap-space-xs rounded-lg bg-error-container text-on-error-container font-body-md-medium text-body-md-medium shadow-sm hover:bg-error-container/80 active:scale-[0.99] transition-all cursor-pointer"
                type="button"
                onClick={handleDeleteIndisponibilite}
              >
                <Icon name="cancel" size={20} />
                <span>Supprimer cette indisponibilité (Libérer)</span>
              </button>
            )}
          </div>
        </div>
        )}
      </div>

      {/* Unavailability Modal ("+ Ajouter une indisponibilité") */}
      <Modal
        isOpen={unavailabilityModalOpen}
        onClose={() => setUnavailabilityModalOpen(false)}
        title="Ajouter une Indisponibilité"
        description="Bloquer un créneau personnel (congé, réunion, garde) et empêcher les réservations"
      >
        <form className="flex flex-col gap-space-md" onSubmit={handleUnavailabilitySubmit}>
          <div className="grid grid-cols-2 gap-space-md">
            <div className="flex flex-col gap-1">
              <label className="font-label-md text-label-md text-on-surface font-medium">
                Date de début
              </label>
              <div className="relative flex items-center">
                <span className="absolute left-3 text-outline">
                  <Icon name="calendar_today" size={18} />
                </span>
                <input
                  className="w-full h-10 pl-10 pr-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary/20 outline-none border border-card-border/60"
                  type="date"
                  value={unavailabilityForm.startDate}
                  onChange={(e) =>
                    setUnavailabilityForm((p) => ({ ...p, startDate: e.target.value }))
                  }
                  required
                />
              </div>
            </div>
            <div className="flex flex-col gap-1">
              <label className="font-label-md text-label-md text-on-surface font-medium">
                Date de fin
              </label>
              <div className="relative flex items-center">
                <span className="absolute left-3 text-outline">
                  <Icon name="calendar_today" size={18} />
                </span>
                <input
                  className="w-full h-10 pl-10 pr-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary/20 outline-none border border-card-border/60"
                  type="date"
                  value={unavailabilityForm.endDate}
                  onChange={(e) =>
                    setUnavailabilityForm((p) => ({ ...p, endDate: e.target.value }))
                  }
                  required
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-space-md">
            <div className="flex flex-col gap-1">
              <label className="font-label-md text-label-md text-on-surface font-medium">
                Heure de début
              </label>
              <div className="relative flex items-center">
                <span className="absolute left-3 text-outline">
                  <Icon name="schedule" size={18} />
                </span>
                <input
                  className="w-full h-10 pl-10 pr-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary/20 outline-none border border-card-border/60"
                  type="time"
                  value={unavailabilityForm.startTime}
                  onChange={(e) =>
                    setUnavailabilityForm((p) => ({ ...p, startTime: e.target.value }))
                  }
                  required
                />
              </div>
            </div>
            <div className="flex flex-col gap-1">
              <label className="font-label-md text-label-md text-on-surface font-medium">
                Heure de fin
              </label>
              <div className="relative flex items-center">
                <span className="absolute left-3 text-outline">
                  <Icon name="schedule" size={18} />
                </span>
                <input
                  className="w-full h-10 pl-10 pr-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary/20 outline-none border border-card-border/60"
                  type="time"
                  value={unavailabilityForm.endTime}
                  onChange={(e) =>
                    setUnavailabilityForm((p) => ({ ...p, endTime: e.target.value }))
                  }
                  required
                />
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label className="font-label-md text-label-md text-on-surface font-medium">
              Répétition
            </label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { key: 'none', label: 'Aucune' },
                { key: 'daily', label: 'Quotidienne' },
                { key: 'weekly', label: 'Hebdomadaire' },
              ].map((r) => (
                <label
                  key={r.key}
                  className={`flex items-center gap-2 p-2 rounded-lg font-body-md-medium text-body-md-medium cursor-pointer transition-colors border ${
                    unavailabilityForm.recurrence === r.key
                      ? 'bg-primary-fixed/40 text-primary border-primary/30 font-semibold'
                      : 'bg-surface-container-low text-on-surface border-card-border/40 hover:bg-surface-container'
                  }`}
                >
                  <input
                    type="radio"
                    name="recurrence"
                    checked={unavailabilityForm.recurrence === r.key}
                    onChange={() =>
                      setUnavailabilityForm((p) => ({ ...p, recurrence: r.key }))
                    }
                    className="accent-primary"
                  />
                  <span>{r.label}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <label className="font-label-md text-label-md text-on-surface font-medium">
              Motif de l'absence / indisponibilité
            </label>
            <select
              className="w-full h-10 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary/20 outline-none border border-card-border/60"
              value={unavailabilityForm.reason}
              onChange={(e) =>
                setUnavailabilityForm((p) => ({ ...p, reason: e.target.value }))
              }
            >
              <option>Congé médical / Récupération</option>
              <option>Enseignement universitaire (Faculté de Médecine)</option>
              <option>Garde d'urgence / Réanimation</option>
              <option>Intervention chirurgicale programmée</option>
              <option>Staff clinique & Commission médicale</option>
              <option>Autre motif personnel</option>
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label className="font-label-md text-label-md text-on-surface font-medium">
              Lieu / Salle
            </label>
            <input
              className="w-full h-10 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary/20 outline-none border border-card-border/60"
              type="text"
              placeholder="Ex: Amphi B Cardiologie, Salle 3B..."
              value={unavailabilityForm.lieuExamen}
              onChange={(e) =>
                setUnavailabilityForm((p) => ({ ...p, lieuExamen: e.target.value }))
              }
            />
          </div>

          <div className="p-space-sm rounded-lg bg-surface-container-high/60 flex items-start gap-space-xs text-on-surface-variant font-label-sm text-label-sm border border-card-border/30">
            <Icon name="info" size={18} className="text-secondary flex-shrink-0" />
            <span>
              Les réservations patients seront automatiquement bloquées sur ces plages pour éviter
              tout conflit d'horaire.
            </span>
          </div>

          <div className="flex items-center justify-end gap-space-sm pt-2 border-t border-card-border/40">
            <button
              className="px-space-md py-2 rounded-lg bg-surface-container-high text-on-surface hover:bg-surface-container-highest font-body-md-medium text-body-md-medium transition-colors cursor-pointer"
              onClick={() => setUnavailabilityModalOpen(false)}
              type="button"
            >
              Annuler
            </button>
            <button
              className="px-space-lg py-2 rounded-lg bg-primary-container text-on-primary font-body-md-medium text-body-md-medium shadow-sm hover:brightness-110 transition-all cursor-pointer"
              type="submit"
            >
              Enregistrer l'indisponibilité
            </button>
          </div>
        </form>
      </Modal>

      {/* Quick Add Modal (Empty cell '+' clicked) */}
      <Modal
        isOpen={quickAddModalOpen}
        onClose={() => setQuickAddModalOpen(false)}
        title="Créer une séance sur ce créneau"
        description={`Planification rapide pour le ${quickAddForm.date} de ${quickAddForm.startTime} à ${quickAddForm.endTime}`}
      >
        <div className="flex border-b border-card-border/50 mb-space-md gap-4">
          <button
            type="button"
            className={`pb-2 font-label-md text-label-md cursor-pointer border-b-2 transition-colors ${
              quickAddType === 'RENDEZ_VOUS'
                ? 'border-primary text-primary font-semibold'
                : 'border-transparent text-outline hover:text-on-surface'
            }`}
            onClick={() => setQuickAddType('RENDEZ_VOUS')}
          >
            Nouveau Rendez-vous Patient
          </button>
          <button
            type="button"
            className={`pb-2 font-label-md text-label-md cursor-pointer border-b-2 transition-colors ${
              quickAddType === 'INDISPONIBILITE'
                ? 'border-primary text-primary font-semibold'
                : 'border-transparent text-outline hover:text-on-surface'
            }`}
            onClick={() => setQuickAddType('INDISPONIBILITE')}
          >
            Bloquer / Indisponibilité
          </button>
        </div>

        <form className="flex flex-col gap-space-md" onSubmit={handleQuickAddSubmit}>
          <div className="grid grid-cols-2 gap-space-md">
            <div className="flex flex-col gap-1">
              <label className="font-label-md text-label-md text-on-surface font-medium">
                Heure Début
              </label>
              <input
                className="w-full h-10 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:ring-2 focus:ring-primary/20 outline-none border border-card-border/60"
                type="time"
                value={quickAddForm.startTime}
                onChange={(e) => setQuickAddForm((p) => ({ ...p, startTime: e.target.value }))}
                required
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="font-label-md text-label-md text-on-surface font-medium">
                Heure Fin
              </label>
              <input
                className="w-full h-10 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:ring-2 focus:ring-primary/20 outline-none border border-card-border/60"
                type="time"
                value={quickAddForm.endTime}
                onChange={(e) => setQuickAddForm((p) => ({ ...p, endTime: e.target.value }))}
                required
              />
            </div>
          </div>

          {quickAddType === 'RENDEZ_VOUS' ? (
            <>
              <div className="grid grid-cols-2 gap-space-md">
                <div className="flex flex-col gap-1">
                  <label className="font-label-md text-label-md text-on-surface font-medium">
                    Nom du Patient
                  </label>
                  <input
                    className="w-full h-10 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:ring-2 focus:ring-primary/20 outline-none border border-card-border/60"
                    type="text"
                    placeholder="Ex: Tarek Chahed"
                    value={quickAddForm.patientNom}
                    onChange={(e) =>
                      setQuickAddForm((p) => ({ ...p, patientNom: e.target.value }))
                    }
                    required
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="font-label-md text-label-md text-on-surface font-medium">
                    Âge du Patient
                  </label>
                  <input
                    className="w-full h-10 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:ring-2 focus:ring-primary/20 outline-none border border-card-border/60"
                    type="text"
                    placeholder="Ex: 50 ans"
                    value={quickAddForm.patientAge}
                    onChange={(e) =>
                      setQuickAddForm((p) => ({ ...p, patientAge: e.target.value }))
                    }
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <label className="font-label-md text-label-md text-on-surface font-medium">
                  Motif de la Consultation
                </label>
                <input
                  className="w-full h-10 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:ring-2 focus:ring-primary/20 outline-none border border-card-border/60"
                  type="text"
                  placeholder="Ex: Bilan de contrôle semestriel"
                  value={quickAddForm.motif}
                  onChange={(e) => setQuickAddForm((p) => ({ ...p, motif: e.target.value }))}
                  required
                />
              </div>

              <div className="grid grid-cols-2 gap-space-md">
                <div className="flex flex-col gap-1">
                  <label className="font-label-md text-label-md text-on-surface font-medium">
                    Lieu d'examen
                  </label>
                  <input
                    className="w-full h-10 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:ring-2 focus:ring-primary/20 outline-none border border-card-border/60"
                    type="text"
                    value={quickAddForm.lieuExamen}
                    onChange={(e) =>
                      setQuickAddForm((p) => ({ ...p, lieuExamen: e.target.value }))
                    }
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="font-label-md text-label-md text-on-surface font-medium">
                    Statut
                  </label>
                  <select
                    className="w-full h-10 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:ring-2 focus:ring-primary/20 outline-none border border-card-border/60"
                    value={quickAddForm.statut}
                    onChange={(e) => setQuickAddForm((p) => ({ ...p, statut: e.target.value }))}
                  >
                    <option value="CONFIRME">Confirmé</option>
                    <option value="EN_ATTENTE">En attente</option>
                    <option value="URGENCE_IA">Triage IA Urgence</option>
                  </select>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="flex flex-col gap-1">
                <label className="font-label-md text-label-md text-on-surface font-medium">
                  Motif du blocage
                </label>
                <select
                  className="w-full h-10 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:ring-2 focus:ring-primary/20 outline-none border border-card-border/60"
                  value={quickAddForm.reason}
                  onChange={(e) => setQuickAddForm((p) => ({ ...p, reason: e.target.value }))}
                >
                  <option>Staff clinique & Commission médicale</option>
                  <option>Enseignement universitaire (Faculté de Médecine)</option>
                  <option>Garde d'urgence / Réanimation</option>
                  <option>Intervention chirurgicale programmée</option>
                  <option>Congé médical / Récupération</option>
                  <option>Autre indisponibilité</option>
                </select>
              </div>

              <div className="flex flex-col gap-1">
                <label className="font-label-md text-label-md text-on-surface font-medium">
                  Salle / Lieu
                </label>
                <input
                  className="w-full h-10 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:ring-2 focus:ring-primary/20 outline-none border border-card-border/60"
                  type="text"
                  value={quickAddForm.lieuExamen}
                  onChange={(e) =>
                    setQuickAddForm((p) => ({ ...p, lieuExamen: e.target.value }))
                  }
                />
              </div>
            </>
          )}

          <div className="flex items-center justify-end gap-space-sm pt-2 border-t border-card-border/40">
            <button
              className="px-space-md py-2 rounded-lg bg-surface-container-high text-on-surface hover:bg-surface-container-highest font-body-md-medium text-body-md-medium transition-colors cursor-pointer"
              onClick={() => setQuickAddModalOpen(false)}
              type="button"
            >
              Annuler
            </button>
            <button
              className="px-space-lg py-2 rounded-lg bg-primary-container text-on-primary font-body-md-medium text-body-md-medium shadow-sm hover:brightness-110 transition-all cursor-pointer"
              type="submit"
            >
              Enregistrer
            </button>
          </div>
        </form>
      </Modal>

      {/* Toast Notification */}
      <Toast
        visible={toastVisible}
        onClose={() => setToastVisible(false)}
        title={toastTitle}
        message={toastMessage}
      />
    </div>
  )
}

export default AgendaPage

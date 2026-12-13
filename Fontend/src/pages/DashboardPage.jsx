import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { Icon } from '../components/ui/Icon'
import { DashboardHeader } from '../components/DashboardHeader'
import { useProfile } from '../hooks/useProfile'
import { apiFetch } from '@/lib/api'

// Tableau de bord du médecin : tout vient de l'API (agenda du jour / de la semaine, patients suivis).

const pad2 = (n) => String(n).padStart(2, '0')
const toYMD = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
function mondayOf(d) {
  const m = new Date(d)
  m.setHours(0, 0, 0, 0)
  m.setDate(m.getDate() - ((m.getDay() + 6) % 7))
  return m
}
const minutesOf = (hhmm) => {
  const [h, m] = String(hhmm || '').split(':').map((x) => parseInt(x, 10))
  return Number.isFinite(h) ? h * 60 + (Number.isFinite(m) ? m : 0) : NaN
}
const isValide = (statut) => String(statut || '').toUpperCase().startsWith('VALID')
const initials = (name) =>
  String(name || '?')
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()

// Classes complètes (Tailwind ne voit pas les noms construits dynamiquement)
const TONE_TEXT = { primary: 'text-primary', secondary: 'text-secondary', tertiary: 'text-tertiary', error: 'text-error' }
const TONE_CHIP = {
  primary: 'bg-primary-fixed text-primary',
  secondary: 'bg-secondary-fixed text-secondary',
  tertiary: 'bg-tertiary-fixed text-tertiary',
}

const STATUT_LABEL = {
  CONFIRME: 'Confirmé',
  EN_ATTENTE: 'En attente',
  URGENCE_IA: 'Urgence IA',
  ANNULE: 'Annulé',
}

function KpiCard({ label, icon, value, unit, footer, tone = 'primary' }) {
  return (
    <div className="bg-surface-container-lowest rounded-xl p-space-md shadow-card border border-card-border/60 flex flex-col justify-between">
      <div className="flex items-center justify-between">
        <span className="font-label-md text-label-md uppercase tracking-wider text-outline font-semibold">{label}</span>
        <div className={`w-8 h-8 rounded-lg bg-surface-container-low ${TONE_TEXT[tone]} flex items-center justify-center`}>
          <Icon name={icon} size={20} />
        </div>
      </div>
      <div className="my-3 flex items-baseline gap-2">
        <span className="font-headline-xl text-headline-xl text-on-surface">{value}</span>
        {unit && <span className="font-body-md text-body-md text-on-surface-variant">{unit}</span>}
      </div>
      <div className="font-label-sm text-label-sm text-on-surface-variant">{footer}</div>
    </div>
  )
}

function QuickAction({ icon, label, onClick, tone = 'primary' }) {
  return (
    <button
      className="w-full h-11 px-4 rounded-lg bg-surface-container-low hover:bg-surface-container text-on-surface transition-all flex items-center justify-between group cursor-pointer border border-card-border/40"
      type="button"
      onClick={onClick}
    >
      <span className="flex items-center gap-3 font-body-md-medium text-body-md-medium">
        <span className={`w-8 h-8 rounded-lg ${TONE_CHIP[tone]} flex items-center justify-center`}>
          <Icon name={icon} size={18} />
        </span>
        <span>{label}</span>
      </span>
      <Icon name="arrow_forward" size={18} className="text-outline group-hover:translate-x-0.5 transition-transform" />
    </button>
  )
}

export function DashboardPage({ onNavigate }) {
  const { profile, loading, error } = useProfile()
  const [week, setWeek] = useState(null)
  const [patients, setPatients] = useState([])
  const [loadingData, setLoadingData] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), 60_000)
    return () => clearInterval(id)
  }, [])

  const todayStr = toYMD(now)
  const monday = mondayOf(now)
  const startStr = toYMD(monday)
  const endStr = toYMD(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6))

  const load = useCallback(async () => {
    setLoadingData(true)
    setLoadError('')
    try {
      const [agenda, mesPatients] = await Promise.all([
        apiFetch(`/api/medecins/me/agenda?startDate=${startStr}&endDate=${endStr}`),
        apiFetch('/api/medecins/me/patients').catch(() => []),
      ])
      setWeek(agenda)
      setPatients(Array.isArray(mesPatients) ? mesPatients : [])
    } catch (err) {
      setLoadError(err.message || 'Impossible de charger le tableau de bord.')
    } finally {
      setLoadingData(false)
    }
  }, [startStr, endStr])

  useEffect(() => {
    load()
  }, [load])

  const items = useMemo(() => week?.items || [], [week])
  const rdvs = useMemo(() => items.filter((i) => i.type === 'RENDEZ_VOUS'), [items])
  const today = useMemo(
    () => rdvs.filter((i) => i.date === todayStr).sort((a, b) => minutesOf(a.heureDebut) - minutesOf(b.heureDebut)),
    [rdvs, todayStr]
  )
  const nowMin = now.getHours() * 60 + now.getMinutes()
  const todayActive = today.filter((i) => i.statut !== 'ANNULE')
  const done = todayActive.filter((i) => minutesOf(i.heureFin) <= nowMin).length
  const urgences = rdvs.filter((i) => i.statut === 'URGENCE_IA' && i.date >= todayStr)
  const rapportsAValider = rdvs.filter((i) => i.rapportId && !isValide(i.rapportStatut) && i.statut !== 'ANNULE')
  const rapportsEnAttenteTotal = patients.reduce((n, p) => n + (p.rapportsEnAttente || 0), 0)
  const urgent = urgences[0]

  const openReport = (item) =>
    onNavigate(`/ai-report?rdv=${encodeURIComponent(item.rendezVousId ?? item.id)}`)
  const openDossier = (item) => onNavigate(`/patient?id=${encodeURIComponent(item.patientId)}`)

  return (
    <div className="flex flex-col w-full gap-space-lg pb-12">
      <DashboardHeader onNavigate={onNavigate} profile={profile} loading={loading} error={error} />

      {loadError && (
        <div className="rounded-xl bg-error-container/40 text-on-error-container p-space-md flex items-center justify-between gap-3">
          <span>{loadError}</span>
          <button type="button" className="font-semibold underline cursor-pointer" onClick={load}>
            Réessayer
          </button>
        </div>
      )}

      {/* Urgence signalée par l'IA (rendez-vous URGENCE_IA à venir) */}
      {urgent && (
        <div className="relative overflow-hidden rounded-xl bg-surface-container-lowest p-space-md shadow-card border border-error/40">
          <div className="absolute left-0 top-0 bottom-0 w-1.5 bg-error" />
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-space-md pl-2">
            <div className="flex items-start gap-space-md">
              <div className="w-11 h-11 rounded-full bg-error-container text-error flex items-center justify-center flex-shrink-0">
                <Icon name="warning" size={24} />
              </div>
              <div>
                <h3 className="font-headline-sm text-headline-sm text-on-surface font-semibold">
                  Urgence signalée par l'IA{urgences.length > 1 ? ` (${urgences.length})` : ''}
                </h3>
                <p className="font-body-md text-body-md text-on-surface-variant">
                  {urgent.patientNom || urgent.titre}
                  {urgent.patientAge ? ` (${urgent.patientAge})` : ''} —{' '}
                  {urgent.date === todayStr ? "aujourd'hui" : new Date(`${urgent.date}T00:00:00`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}{' '}
                  à {urgent.heureDebut}
                  {urgent.motif ? ` · ${urgent.motif}` : ''}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              {urgent.rapportId && (
                <button
                  type="button"
                  className="h-10 px-4 rounded-lg bg-error text-on-error font-body-md-medium shadow-sm hover:brightness-110 cursor-pointer flex items-center gap-1.5"
                  onClick={() => openReport(urgent)}
                >
                  <Icon name="description" size={18} /> Rapport IA
                </button>
              )}
              <button
                type="button"
                className="h-10 px-4 rounded-lg bg-surface-container-high text-on-surface font-body-md-medium hover:bg-surface-container-highest cursor-pointer"
                onClick={() => onNavigate('/agenda')}
              >
                Voir l'agenda
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Indicateurs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-space-md">
        <KpiCard
          label="Rendez-vous aujourd'hui"
          icon="calendar_month"
          value={loadingData ? '…' : todayActive.length}
          unit="consultations"
          footer={todayActive.length ? `${done} terminée(s) · ${todayActive.length - done} à venir` : 'Aucune consultation prévue'}
        />
        <KpiCard
          label="Cette semaine"
          icon="date_range"
          value={loadingData ? '…' : rdvs.filter((i) => i.statut !== 'ANNULE').length}
          unit="rendez-vous"
          footer={`Taux d'occupation : ${week?.tauxOccupation ?? 0} %`}
          tone="secondary"
        />
        <KpiCard
          label="Rapports IA à valider"
          icon="auto_awesome"
          value={loadingData ? '…' : rapportsEnAttenteTotal}
          unit="rapports"
          footer={rapportsEnAttenteTotal ? 'Brouillons rédigés par l\'IA, à relire' : 'Tout est validé'}
          tone="tertiary"
        />
        <KpiCard
          label="Patients suivis"
          icon="groups"
          value={loadingData ? '…' : patients.length}
          unit="patients"
          footer={urgences.length ? `${urgences.length} urgence(s) IA à venir` : 'Aucune urgence IA'}
          tone="error"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-space-lg items-start">
        {/* Consultations du jour */}
        <div className="lg:col-span-7 xl:col-span-8 bg-surface-container-lowest rounded-xl shadow-card border border-card-border/60 overflow-hidden">
          <div className="p-space-md flex items-center justify-between gap-space-sm border-b border-card-border/40">
            <div className="flex items-center gap-space-sm">
              <Icon name="view_timeline" size={24} className="text-primary" />
              <div>
                <h2 className="font-headline-sm text-headline-sm text-on-surface">Consultations du jour</h2>
                <span className="font-label-sm text-label-sm text-on-surface-variant">
                  {now.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}
                </span>
              </div>
            </div>
            <button
              type="button"
              className="px-3 py-1.5 rounded-lg bg-surface-container-low text-on-surface-variant hover:bg-surface-container font-label-md cursor-pointer"
              onClick={() => onNavigate('/agenda')}
            >
              Ouvrir l'agenda
            </button>
          </div>

          {loadingData ? (
            <p className="p-space-lg text-center text-outline">Chargement…</p>
          ) : today.length === 0 ? (
            <div className="p-space-lg flex flex-col items-center text-center gap-2 text-outline">
              <Icon name="event_available" size={32} />
              <p>Aucune consultation aujourd'hui.</p>
            </div>
          ) : (
            <div className="flex flex-col divide-y divide-card-border/40">
              {today.map((item) => {
                const urgentItem = item.statut === 'URGENCE_IA'
                const cancelled = item.statut === 'ANNULE'
                const past = minutesOf(item.heureFin) <= nowMin
                return (
                  <div
                    key={item.id}
                    className={`p-space-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-space-md ${
                      urgentItem ? 'bg-error-container/10' : ''
                    } ${cancelled || past ? 'opacity-60' : ''}`}
                  >
                    <div className="flex items-start gap-space-md">
                      <div
                        className={`flex flex-col items-center justify-center w-14 h-14 rounded-lg flex-shrink-0 ${
                          urgentItem ? 'bg-error-container/30 text-error' : 'bg-surface-container-low text-on-surface'
                        }`}
                      >
                        <span className="font-body-md-medium leading-none">{item.heureDebut}</span>
                        <span className="font-label-sm text-[10px] mt-1">{item.heureFin}</span>
                      </div>
                      {item.patientPhoto ? (
                        <img className="w-11 h-11 rounded-full object-cover flex-shrink-0" alt="" src={item.patientPhoto} />
                      ) : (
                        <div className="w-11 h-11 rounded-full bg-primary-fixed text-on-primary-fixed flex items-center justify-center font-semibold flex-shrink-0">
                          {initials(item.patientNom || item.titre)}
                        </div>
                      )}
                      <div className="flex flex-col">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-headline-sm text-headline-sm text-on-surface font-semibold">
                            {item.patientNom || item.titre}
                          </span>
                          {item.patientAge && (
                            <span className="font-label-sm text-label-sm text-on-surface-variant">{item.patientAge}</span>
                          )}
                        </div>
                        {item.motif && <span className="font-body-md text-body-md text-on-surface-variant">{item.motif}</span>}
                        <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded text-[11px] font-semibold ${
                              urgentItem ? 'bg-error-container text-error' : 'bg-surface-container-high text-on-surface-variant'
                            }`}
                          >
                            {STATUT_LABEL[item.statut] || item.statut}
                          </span>
                          {item.rapportId && (
                            <span
                              className={`inline-flex px-2 py-0.5 rounded text-[11px] font-semibold ${
                                isValide(item.rapportStatut)
                                  ? 'bg-secondary-container text-on-secondary-container'
                                  : 'bg-tertiary-fixed text-on-tertiary-fixed-variant'
                              }`}
                            >
                              {isValide(item.rapportStatut) ? 'Rapport validé' : 'Rapport IA à valider'}
                            </span>
                          )}
                          {item.lieuExamen && (
                            <span className="inline-flex px-2 py-0.5 rounded text-[11px] bg-surface-container-high text-on-surface-variant">
                              {item.lieuExamen}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <div className="flex sm:flex-col items-center sm:items-end gap-2 w-full sm:w-auto justify-end flex-shrink-0">
                      {item.patientId && (
                        <button
                          className="h-9 px-3 rounded-lg bg-surface-container text-on-surface hover:bg-surface-container-high font-label-md cursor-pointer"
                          type="button"
                          onClick={() => openDossier(item)}
                        >
                          Ouvrir dossier
                        </button>
                      )}
                      {item.rapportId && (
                        <button
                          className="h-9 px-3.5 rounded-lg bg-primary-container text-on-primary hover:brightness-105 shadow-sm font-label-md flex items-center gap-1.5 cursor-pointer"
                          type="button"
                          onClick={() => openReport(item)}
                        >
                          <Icon name="stethoscope" size={16} />
                          <span>Rapport IA</span>
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 xl:col-span-4 flex flex-col gap-space-lg">
          {/* Rapports IA à valider (semaine en cours) */}
          <div className="bg-surface-container-lowest rounded-xl shadow-card border border-card-border/60 p-space-md flex flex-col gap-space-sm">
            <div className="flex items-center gap-2">
              <Icon name="auto_awesome" size={22} className="text-tertiary" />
              <h3 className="font-headline-sm text-headline-sm text-on-surface font-semibold">Rapports IA à valider</h3>
            </div>
            {rapportsAValider.length === 0 ? (
              <p className="font-body-md text-outline">Aucun rapport en attente cette semaine.</p>
            ) : (
              rapportsAValider.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="w-full text-left p-3 rounded-lg bg-surface-container-low hover:bg-surface-container border border-card-border/40 cursor-pointer flex items-center justify-between gap-2"
                  onClick={() => openReport(item)}
                >
                  <span className="flex flex-col min-w-0">
                    <span className="font-body-md-medium text-on-surface truncate">{item.patientNom || item.titre}</span>
                    <span className="font-label-sm text-outline truncate">
                      {new Date(`${item.date}T00:00:00`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })}{' '}
                      à {item.heureDebut}
                      {item.motif ? ` · ${item.motif}` : ''}
                    </span>
                  </span>
                  <Icon name="arrow_forward" size={18} className="text-outline flex-shrink-0" />
                </button>
              ))
            )}
          </div>

          {/* Actions rapides : liens vers les vraies pages */}
          <div className="bg-surface-container-lowest rounded-xl shadow-card border border-card-border/60 p-space-md flex flex-col gap-2.5">
            <div className="flex items-center gap-2 mb-1">
              <Icon name="bolt" size={22} className="text-primary" />
              <h3 className="font-headline-sm text-headline-sm text-on-surface font-semibold">Actions rapides</h3>
            </div>
            <QuickAction icon="folder_shared" label="Mes patients et dossiers" onClick={() => onNavigate('/patient')} />
            <QuickAction icon="calendar_month" label="Mon agenda" onClick={() => onNavigate('/agenda')} tone="secondary" />
            <QuickAction icon="event_busy" label="Poser une indisponibilité" onClick={() => onNavigate('/agenda')} tone="tertiary" />
          </div>
        </div>
      </div>
    </div>
  )
}

export default DashboardPage

import React, { useEffect, useState } from 'react'
import { Icon } from './ui/Icon'
import { apiFetch } from '@/lib/api'
import { isRobotJobActive, requestRobotGuide, robotErrorMessage } from '@/lib/robot'

// Robot guide : le patient qui a un rendez-vous maintenant demande au robot de l'accueil de
// l'accompagner jusqu'au cabinet du médecin (bouton, ou à la voix en derja / français / anglais).
// Un seul robot : s'il accompagne déjà un autre patient, la demande attend (« il arrive bientôt »).

function tone(job) {
  if (job.status === 'guiding') return ['En route', 'bg-[#DFF1EE] text-[#186464]', 'directions_walk']
  if (job.status === 'arrived' || job.status === 'done') return ['Arrivé', 'bg-[#DFF1EE] text-[#186464]', 'check_circle']
  if (job.status === 'failed') return ['Interrompu', 'bg-[#FCEDEC] text-[#B3261E]', 'error']
  if (job.status === 'cancelled') return ['Annulé', 'bg-[#EEF0F0] text-[#5F7C7E]', 'cancel']
  if (!job.robot_online) return ['Indisponible', 'bg-[#FFF6E5] text-[#8A5A00]', 'wifi_off']
  if (job.ahead > 0 || !job.robot_at_reception) return ['Arrive bientôt', 'bg-[#FFF6E5] text-[#8A5A00]', 'schedule']
  return ['Arrive', 'bg-[#DFF1EE] text-[#186464]', 'smart_toy']
}

/**
 * @param rdv     rendez-vous imminent (GET /ai/robot/eligible) ou null
 * @param job     demande de guidage en cours ou null
 * @param onJob   (job|null) => void
 * @param onVoice () => void   ouvre l'appel vocal en mode « guidage »
 */
export function RobotGuide({ rdv, job, onJob, onVoice }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const active = isRobotJobActive(job)

  // Suivi de la demande toutes les 2 s tant que le robot n'a pas fini.
  useEffect(() => {
    if (!active) return
    let stop = false
    const id = setInterval(async () => {
      try {
        const next = await apiFetch(`/ai/robot/guide/${job.id}`)
        if (!stop) onJob(next)
      } catch (e) {
        if (!stop && e.status === 404) onJob(null)
      }
    }, 2000)
    return () => {
      stop = true
      clearInterval(id)
    }
  }, [active, job?.id, onJob])

  async function ask() {
    setBusy(true)
    setError('')
    try {
      onJob(await requestRobotGuide(rdv?.id))
    } catch (e) {
      setError(robotErrorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  async function cancel() {
    try {
      onJob(await apiFetch(`/ai/robot/guide/${job.id}`, { method: 'DELETE' }))
    } catch (e) {
      setError(robotErrorMessage(e))
    }
  }

  if (!rdv && !job) return null

  return (
    <div className="bg-white border border-[#5CC4B8] rounded-lg p-4 space-y-3">
      <div className="flex items-center gap-2">
        <div className="h-9 w-9 rounded-full bg-[#0B2F33] text-white flex items-center justify-center">
          <Icon name="smart_toy" size={20} />
        </div>
        <div className="flex-1">
          <p className="font-semibold text-[#0B2F33]">Robot guide</p>
          {rdv && (
            <p className="text-[13px] text-[#5F7C7E]">
              Rendez-vous maintenant · Dr {rdv.doctorNom} · {rdv.heureDebut}
            </p>
          )}
        </div>
        {job && (() => {
          const [label, cls, icon] = tone(job)
          return (
            <span className={`text-[12px] font-semibold px-2 py-0.5 rounded flex items-center gap-1 ${cls}`}>
              <Icon name={icon} size={14} /> {label}
            </span>
          )
        })()}
      </div>

      {job && (
        <p className="text-[14px] text-[#0B2F33] leading-relaxed" aria-live="polite">
          {job.status === 'queued' && (job.ahead > 0 || !job.robot_at_reception) && (
            <span className="inline-block h-3 w-3 mr-2 align-middle rounded-full border-2 border-[#8A5A00] border-t-transparent animate-spin" />
          )}
          {job.text || job.message}
        </p>
      )}

      {(!job || !active) && rdv && (
        <div className="flex flex-wrap gap-2">
          <button
            onClick={ask}
            disabled={busy}
            className="h-10 px-3 rounded-md bg-[#1F7A7A] hover:bg-[#186464] text-white text-[14px] font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <Icon name="directions_walk" size={18} /> {busy ? 'Demande…' : 'Me guider vers le cabinet'}
          </button>
          <button
            onClick={onVoice}
            disabled={busy}
            className="h-10 px-3 rounded-md border border-[#C9D8D8] hover:bg-[#F3F8F7] text-[#0B2F33] text-[14px] font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
            title="Demandez en derja, en français ou en anglais"
          >
            <Icon name="mic" size={18} /> Demander par la voix
          </button>
        </div>
      )}

      {job?.status === 'queued' && (
        <button onClick={cancel} className="text-[13px] font-semibold text-[#B3261E] hover:underline cursor-pointer">
          Annuler la demande
        </button>
      )}

      {error && (
        <p role="alert" className="text-[13px] text-[#B3261E] bg-[#FCEDEC] border border-[#F2C4C1] rounded-md px-3 py-2">
          {error}
        </p>
      )}
    </div>
  )
}

export default RobotGuide

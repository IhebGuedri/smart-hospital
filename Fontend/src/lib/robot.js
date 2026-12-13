import { apiFetch } from '@/lib/api'

// Robot guide (service IA -> serveur du robot). Voir components/RobotGuide.jsx.

const ACTIVE = ['queued', 'guiding', 'arrived']

export const robotErrorMessage = (e) =>
  e?.data?.detail?.message || (typeof e?.data?.detail === 'string' ? e.data.detail : '') || e?.message || 'Le robot ne répond pas.'

export const isRobotJobActive = (job) => !!job && ACTIVE.includes(job.status)

/** Demande le guidage (rendez-vous imminent du patient). Renvoie la demande créée. */
export async function requestRobotGuide(rendezVousId) {
  return apiFetch('/ai/robot/guide', {
    method: 'POST',
    body: JSON.stringify(rendezVousId ? { rendez_vous_id: String(rendezVousId) } : {}),
  })
}

import React, { useCallback, useEffect, useState } from 'react'
import { Icon } from '../components/ui/Icon'
import { apiFetch } from '@/lib/api'

// Espace administrateur : gestion du robot guide (serveur Robot/raspberry, via Spring /admin/robot).
// Le principe de navigation ne change pas : on conduit le robot à la télécommande depuis l'accueil
// pour ENREGISTRER le trajet vers une salle, puis le robot REJOUE ce trajet (Aller) et revient (Retour).

const fmtStep = ([t, v]) =>
  t === 1 ? `Avancer ${(v / 10).toFixed(1)} cm`
    : t === 2 ? `Reculer ${(v / 10).toFixed(1)} cm`
      : `Tourner ${v >= 0 ? 'à gauche' : 'à droite'} ${(Math.abs(v) / 10).toFixed(1)}°`

function fmtStatus(s) {
  if (!s) return '—'
  const map = { RECORDING: 'Enregistrement en cours', IDLE: 'Prêt', ARRIVED: 'Arrivé à destination', STOPPED: 'Arrêté',
    LOADED: 'Trajet reçu', NO_PATH: 'Aucun trajet', NOT_RECORDING: 'Pas en enregistrement', OBSTACLE: 'Obstacle : contournement',
    BLOCKED: 'Bloqué', GYRO_ERROR: 'Erreur gyroscope' }
  if (map[s]) return map[s]
  if (s.startsWith('REPLAY')) return `En route — étape ${s.slice(7)}`
  return s
}

const PHASE = {
  reception: ["À l'accueil, prêt à guider", 'bg-[#DFF1EE] text-[#186464]'],
  guiding: ['Guide un patient', 'bg-[#DFF1EE] text-[#186464]'],
  at_room: ['Arrivé au cabinet, va revenir', 'bg-[#DFF1EE] text-[#186464]'],
  returning: ["Revient à l'accueil", 'bg-[#FFF6E5] text-[#8A5A00]'],
  blocked: ["Bloqué : ramenez-le à l'accueil", 'bg-[#FCEDEC] text-[#B3261E]'],
  manual: ['Commandé à la main (guidages en pause)', 'bg-[#FFF6E5] text-[#8A5A00]'],
}
const JOB = { queued: 'En attente', guiding: 'En route', arrived: 'Arrivé', done: 'Terminé', failed: 'Échec', cancelled: 'Annulé' }

function Badge({ ok, label }) {
  return (
    <span className={`text-[12px] font-semibold px-2.5 py-1 rounded-full ${ok ? 'bg-[#DFF1EE] text-[#186464]' : 'bg-[#FCEDEC] text-[#B3261E]'}`}>
      {label} {ok ? '✓' : '✗'}
    </span>
  )
}

const card = 'bg-white rounded-lg border border-[#E3ECEB] p-5'
const btn = 'h-9 px-3 rounded-md text-[14px] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50'
const primary = `${btn} bg-[#1F7A7A] hover:bg-[#186464] text-white`
const outline = `${btn} border border-[#C9D8D8] hover:bg-[#F3F8F7] text-[#0B2F33] bg-white`
const small = 'h-8 px-2.5 rounded-md text-[13px] font-semibold cursor-pointer border border-[#C9D8D8] hover:bg-[#F3F8F7] text-[#0B2F33] bg-white'

export function RobotAdminPage() {
  const [s, setS] = useState(null)
  const [down, setDown] = useState('')
  const [doctors, setDoctors] = useState([])
  const [room, setRoom] = useState('')
  const [opened, setOpened] = useState(() => new Set())
  const [error, setError] = useState('')

  const refresh = useCallback(async () => {
    try {
      setS(await apiFetch('/api/admin/robot/state'))
      setDown('')
    } catch (e) {
      setDown(e.message || 'Serveur du robot injoignable.')
    }
  }, [])

  useEffect(() => {
    const first = setTimeout(refresh, 0)
    const id = setInterval(refresh, 1500)
    apiFetch('/api/admin/doctors').then((d) => setDoctors(d || [])).catch(() => setDoctors([]))
    return () => {
      clearTimeout(first)
      clearInterval(id)
    }
  }, [refresh])

  async function call(path, method = 'POST', body) {
    setError('')
    try {
      await apiFetch(`/api/admin/robot${path}`, { method, body: body ? JSON.stringify(body) : method === 'POST' ? '{}' : undefined })
    } catch (e) {
      setError(e.message || 'Erreur du robot.')
    }
    refresh()
  }

  const rename = (r) => {
    const n = window.prompt('Nouveau nom de la salle :', r.name)
    if (n && n.trim()) call(`/rooms/${r.id}/rename`, 'POST', { name: n.trim() })
  }
  const remove = (r) => {
    if (window.confirm(`Supprimer le trajet « ${r.name} » ?`)) call(`/rooms/${r.id}`, 'DELETE')
  }
  const toggle = (id) =>
    setOpened((o) => {
      const n = new Set(o)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })

  let help = ''
  if (s && !s.mqtt_connected) help = `Le serveur du robot n'arrive pas à joindre le broker MQTT (${s.broker}). Vérifiez le Raspberry Pi et Mosquitto.`
  else if (s && !s.online) help = "L'ESP32-CAM n'est pas connectée : vérifiez son alimentation et son Wi-Fi."
  else if (s && !s.arduino_ok) help = "L'ESP32-CAM est en ligne mais l'Arduino ne répond pas (câblage D7/D8, GND commun, alimentation des moteurs)."

  const recording = s?.status === 'RECORDING' || s?.pending_room
  const [phaseLabel, phaseCls] = PHASE[s?.guide_phase] || [s?.guide_phase || '—', 'bg-[#EEF0F0] text-[#5F7C7E]']
  const jobs = (s?.guide_jobs || []).slice().reverse()

  return (
    <div className="max-w-5xl mx-auto py-4 space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold text-[#0B2F33] flex items-center gap-2">
            <Icon name="smart_toy" size={26} className="text-[#1F7A7A]" /> Robot guide
          </h1>
          <div className="flex flex-wrap gap-1.5 mt-2">
            <Badge ok={!!s?.mqtt_connected} label="Broker" />
            <Badge ok={!!s?.online} label="ESP32-CAM" />
            <Badge ok={!!s?.arduino_ok} label="Arduino" />
          </div>
        </div>
        <button onClick={() => call('/stop')} className="h-11 px-6 rounded-md bg-[#B3261E] hover:bg-[#93201A] text-white font-bold cursor-pointer">
          STOP
        </button>
      </header>

      {down && <p role="alert" className="text-[14px] text-[#B3261E] bg-[#FCEDEC] border border-[#F2C4C1] rounded-md px-3.5 py-2.5">{down}</p>}
      {error && <p role="alert" className="text-[14px] text-[#B3261E] bg-[#FCEDEC] border border-[#F2C4C1] rounded-md px-3.5 py-2.5">{error}</p>}

      <div className="grid md:grid-cols-2 gap-5">
        <section className={card}>
          <h2 className="font-semibold text-[#0B2F33] mb-2">État du robot</h2>
          <p className="text-[15px] text-[#0B2F33]">{fmtStatus(s?.status)}</p>
          <p className="text-[14px] text-[#5F7C7E] min-h-[1.2em] mt-1">{s?.message}</p>
          {help && <p className="mt-2 text-[13px] bg-[#FFF6E5] text-[#8A5A00] rounded-md px-3 py-2">{help}</p>}
          <button onClick={() => call('/ping')} className={`${outline} mt-3`}>
            <Icon name="network_check" size={18} /> Tester la liaison
          </button>
        </section>

        <section className={card}>
          <h2 className="font-semibold text-[#0B2F33] mb-2">Guidage des patients</h2>
          <span className={`inline-block text-[13px] font-semibold px-2.5 py-1 rounded ${phaseCls}`}>{phaseLabel}</span>
          <p className="text-[13px] text-[#5F7C7E] mt-2">
            Le robot part de l'accueil, accompagne le patient jusqu'au cabinet, puis revient seul à l'accueil.
          </p>
          <button onClick={() => call('/guide/reset')} className={`${outline} mt-3`}>
            <Icon name="home" size={18} /> Robot à l'accueil (reprendre les guidages)
          </button>
          <ul className="mt-3 divide-y divide-[#E3ECEB] text-[14px]">
            {jobs.length === 0 && <li className="py-2 text-[#5F7C7E]">Aucune demande.</li>}
            {jobs.map((j) => (
              <li key={j.id} className="py-2 flex justify-between gap-2">
                <span className="text-[#0B2F33]">{j.patient} → {j.room}</span>
                <span className="text-[#5F7C7E] whitespace-nowrap">
                  {JOB[j.status] || j.status}{j.status === 'queued' && j.ahead ? ` (${j.ahead} avant)` : ''}
                </span>
              </li>
            ))}
          </ul>
        </section>
      </div>

      <section className={card}>
        <h2 className="font-semibold text-[#0B2F33] mb-1">Nouveau trajet</h2>
        <p className="text-[13px] text-[#5F7C7E] mb-3">
          Placez le robot à l'accueil, donnez le nom de la salle, cliquez « Commencer », conduisez-le avec la
          télécommande jusqu'au cabinet, puis « Enregistrer le trajet ».
        </p>
        <div className="flex flex-wrap gap-2">
          <input
            value={room}
            onChange={(e) => setRoom(e.target.value)}
            placeholder="Nom de la salle (ex. Dr Aya)"
            className="flex-1 min-w-[220px] h-10 px-3 rounded-md border border-[#C9D8D8] focus:border-[#1F7A7A] outline-none text-[15px]"
          />
          <button onClick={() => call('/record/start', 'POST', { room })} disabled={!room.trim()} className={primary}>
            <Icon name="fiber_manual_record" size={18} /> Commencer l'enregistrement
          </button>
          <button onClick={() => call('/record/stop')} className={outline}>
            <Icon name="save" size={18} /> Enregistrer le trajet
          </button>
        </div>
        {recording && s?.live_steps?.length > 0 && (
          <ol className="list-decimal pl-6 mt-3 text-[14px] text-[#5F7C7E]">
            {s.live_steps.map((st, i) => <li key={i}>{fmtStep(st)}</li>)}
          </ol>
        )}
      </section>

      <section className={card}>
        <h2 className="font-semibold text-[#0B2F33] mb-3">Salles enregistrées</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-[14px]">
            <thead>
              <tr className="text-left text-[12px] text-[#5F7C7E] border-b border-[#E3ECEB]">
                <th className="py-2 pr-2">Salle</th>
                <th className="py-2 pr-2">Médecin</th>
                <th className="py-2 pr-2">Étapes</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {(s?.rooms || []).length === 0 && (
                <tr><td colSpan={4} className="py-3 text-[#5F7C7E]">Aucun trajet enregistré.</td></tr>
              )}
              {(s?.rooms || []).map((r) => (
                <tr key={r.id} className="border-b border-[#E3ECEB] align-top">
                  <td className="py-2.5 pr-2">
                    <p className="font-semibold text-[#0B2F33]">{r.name}</p>
                    {opened.has(r.id) && (
                      <ol className="list-decimal pl-5 mt-1 text-[13px] text-[#5F7C7E]">
                        {r.steps.map((st, i) => <li key={i}>{fmtStep(st)}</li>)}
                      </ol>
                    )}
                  </td>
                  <td className="py-2.5 pr-2">
                    <select
                      value={r.doctor || ''}
                      onChange={(e) => call(`/rooms/${r.id}/doctor`, 'POST', { doctor: e.target.value })}
                      className="h-8 px-2 rounded-md border border-[#C9D8D8] bg-white text-[13px] max-w-[200px]"
                    >
                      <option value="">D'après le nom de la salle</option>
                      {doctors.map((d) => <option key={d.id} value={d.id}>Dr {d.name}</option>)}
                      {r.doctor && !doctors.some((d) => d.id === r.doctor) && <option value={r.doctor}>{r.doctor}</option>}
                    </select>
                  </td>
                  <td className="py-2.5 pr-2">{r.steps.length}</td>
                  <td className="py-2.5">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <button onClick={() => call(`/rooms/${r.id}/go`)} className="h-8 px-2.5 rounded-md text-[13px] font-semibold cursor-pointer bg-[#1F7A7A] hover:bg-[#186464] text-white">Aller</button>
                      <button onClick={() => call(`/rooms/${r.id}/return`)} className={small}>Retour</button>
                      <button onClick={() => toggle(r.id)} className={small}>{opened.has(r.id) ? 'Masquer' : 'Voir'}</button>
                      <button onClick={() => rename(r)} className={small}>Renommer</button>
                      <button onClick={() => remove(r)} className={`${small} text-[#B3261E]`}>Supprimer</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}

export default RobotAdminPage

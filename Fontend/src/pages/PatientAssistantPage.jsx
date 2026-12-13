import React, { useCallback, useEffect, useRef, useState } from 'react'
import { Icon } from '../components/ui/Icon'
import { apiFetch, apiStream } from '@/lib/api'
import { VoiceCall } from '../components/VoiceCall'
import { RobotGuide } from '../components/RobotGuide'
import { isRobotJobActive, requestRobotGuide, robotErrorMessage } from '@/lib/robot'

// Espace patient : chatbot de pré-triage (modèle personnel) + agent LangGraph qui
// choisit le spécialiste, lit son emploi du temps et réserve le rendez-vous.
// Même parcours que l'application mobile (le scan CIN se fait sur le mobile ou à l'inscription).

const JOURS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.']
const fmtDate = (iso) => {
  const d = new Date(`${iso}T00:00:00`)
  return `${JOURS[d.getDay()]} ${iso.slice(8)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
}
const newSessionId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
const isArabic = (s) => /[؀-ۿ]/.test(s || '')
const WELCOME = {
  role: 'assistant',
  content:
    "Bonjour 👋 Je suis l'assistant de l'hôpital. Décrivez ce qui ne va pas : je vous poserai quelques questions, puis je vous trouverai le bon médecin et un rendez-vous.",
}
const STATUT = {
  EN_ATTENTE: ['En attente', 'bg-[#FFF6E5] text-[#8A5A00]'],
  CONFIRME: ['Confirmé', 'bg-[#DFF1EE] text-[#186464]'],
  URGENCE_IA: ['Urgence signalée', 'bg-[#FCEDEC] text-[#B3261E]'],
  ANNULE: ['Annulé', 'bg-[#EEF0F0] text-[#5F7C7E]'],
}

function Rich({ text }) {
  return text.split(/(\*\*[^*]+\*\*)/g).map((p, i) =>
    p.startsWith('**') ? <strong key={i}>{p.slice(2, -2)}</strong> : <React.Fragment key={i}>{p}</React.Fragment>,
  )
}

export function PatientAssistantPage() {
  const [sessionId, setSessionId] = useState(newSessionId)
  const [messages, setMessages] = useState([WELCOME])
  const [options, setOptions] = useState([])
  const [stage, setStage] = useState('triage')
  const [triage, setTriage] = useState(null)
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [rdvs, setRdvs] = useState(null)
  const [step, setStep] = useState('')
  const [calling, setCalling] = useState(false) // false | 'chat' | 'guide'
  const [robotRdv, setRobotRdv] = useState(null) // rendez-vous imminent : le robot peut guider le patient
  const [robotJob, setRobotJob] = useState(null)
  const endRef = useRef(null)
  const abortRef = useRef(null)

  useEffect(() => () => abortRef.current?.abort(), [])

  const loadRdvs = useCallback(async () => {
    try {
      setRdvs(await apiFetch('/api/patient/rendez-vous'))
    } catch {
      setRdvs([])
    }
  }, [])

  const loadRobotRdv = useCallback(async () => {
    try {
      const res = await apiFetch('/ai/robot/eligible')
      setRobotRdv(res?.enabled ? res.rendez_vous : null)
    } catch {
      setRobotRdv(null)
    }
  }, [])

  useEffect(() => {
    loadRdvs()
  }, [loadRdvs])

  // Un rendez-vous devient « imminent » avec le temps : on revérifie chaque minute.
  useEffect(() => {
    loadRobotRdv()
    const id = setInterval(loadRobotRdv, 60_000)
    return () => clearInterval(id)
  }, [loadRobotRdv, rdvs])

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [messages, busy, options])

  function applyView(res) {
    setOptions(res.options || [])
    if (res.stage) setStage(res.stage)
    if (res.triage?.conclu) setTriage(res.triage)
    if (res.stage === 'termine') loadRdvs()
    if (res.robot) setRobotJob(res.robot)
  }

  async function guideFromChat() {
    setError('')
    try {
      const job = await requestRobotGuide(robotRdv?.id)
      setRobotJob(job)
      setMessages((m) => [...m, { role: 'assistant', content: `🤖 ${job.text}` }])
    } catch (e) {
      setError(robotErrorMessage(e))
    }
  }

  async function send(text) {
    const msg = (text ?? input).trim()
    if (!msg || busy) return
    setInput('')
    setError('')
    setOptions([])
    setStep('')
    // Bulle utilisateur + bulle assistant vide remplie au fil des tokens.
    setMessages((m) => [...m, { role: 'user', content: msg }, { role: 'assistant', content: '', streaming: true }])
    setBusy(true)
    const setLast = (fn) =>
      setMessages((m) => {
        const last = m[m.length - 1]
        if (!last?.streaming) return m
        return [...m.slice(0, -1), fn(last)]
      })
    const ctrl = new AbortController()
    abortRef.current = ctrl
    let finished = false
    try {
      const stream = apiStream('/ai/chat/stream', {
        method: 'POST',
        body: JSON.stringify({ session_id: sessionId, message: msg }),
        signal: ctrl.signal,
      })
      for await (const { event, data } of stream) {
        if (event === 'token') {
          const t = data?.t ?? ''
          if (t) setLast((b) => ({ ...b, content: b.content + t }))
        } else if (event === 'step') {
          setStep(data?.label || data?.node || '')
        } else if (event === 'done') {
          finished = true
          setLast((b) => ({ role: 'assistant', content: data?.reply ?? b.content }))
          applyView(data || {})
          break
        } else if (event === 'error') {
          throw Object.assign(new Error(data?.detail || "L'assistant ne répond pas."), { status: data?.status })
        }
        // 'ping' et événements inconnus : ignorés
      }
      if (!finished) throw new Error('La réponse de l’assistant a été interrompue.')
    } catch (e) {
      if (ctrl.signal.aborted) return
      setError(e.message || "L'assistant ne répond pas.")
      // Retire la bulle assistant partielle et le message utilisateur pour permettre de renvoyer.
      setMessages((m) => (m[m.length - 1]?.streaming ? m.slice(0, -2) : m))
      setInput(msg)
    } finally {
      if (abortRef.current === ctrl) abortRef.current = null
      setBusy(false)
      setStep('')
    }
  }

  function restart() {
    abortRef.current?.abort()
    setSessionId(newSessionId())
    setMessages([WELCOME])
    setOptions([])
    setStage('triage')
    setTriage(null)
    setError('')
  }

  async function cancel(r) {
    if (!window.confirm(`Annuler le rendez-vous du ${fmtDate(r.date)} à ${r.heureDebut} avec Dr ${r.doctorNom} ?`)) return
    try {
      await apiFetch(`/api/patient/rendez-vous/${r.id}`, { method: 'DELETE' })
      loadRdvs()
    } catch (e) {
      setError(e.message)
    }
  }

  const today = new Date().toISOString().slice(0, 10)
  const upcoming = (rdvs || []).filter((r) => r.statut !== 'ANNULE' && r.date >= today)
  const urgent = triage?.urgence === 'ELEVEE'

  return (
    <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-[1fr_340px] gap-6 py-4">
      {/* Chat */}
      <section className="bg-white rounded-lg border border-[#E3ECEB] flex flex-col h-[calc(100vh-9rem)] min-h-[520px] overflow-hidden">
        <header className="px-5 py-4 bg-[#0B2F33] text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-full bg-[#1F7A7A] flex items-center justify-center">
              <Icon name="smart_toy" size={22} />
            </div>
            <div>
              <p className="font-semibold">Assistant d'orientation</p>
              <p className="text-[13px] text-[#9FD6CF]">Pré-triage IA · ne remplace pas un avis médical</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            {stage !== 'triage' && (
              <button onClick={restart} className="text-[13px] font-semibold text-[#9FD6CF] hover:text-white cursor-pointer">
                Nouvelle consultation
              </button>
            )}
            <button
              onClick={() => setCalling('chat')}
              disabled={busy || !!calling}
              className="h-9 px-3 rounded-md bg-[#1F7A7A] hover:bg-[#25908F] text-white text-[14px] font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
              title="Parler à l'assistant (derja, français ou anglais)"
            >
              <Icon name="call" size={18} /> Appeler
            </button>
          </div>
        </header>

        {triage && (
          <div className={`px-5 py-2.5 text-[14px] font-semibold ${urgent ? 'bg-[#FCEDEC] text-[#B3261E]' : 'bg-[#DFF1EE] text-[#0B2F33]'}`}>
            {urgent ? '⚠️ Urgence' : 'Orientation'} : {triage.maladie}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-5 space-y-3 bg-[#F6FAF9]">
          {messages.map((m, i) => m.streaming && !m.content ? null : (
            <div key={i} className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div
                dir={isArabic(m.content) ? 'rtl' : 'ltr'}
                className={`max-w-[80%] whitespace-pre-line rounded-2xl px-4 py-3 text-[15px] leading-relaxed ${
                  m.role === 'user'
                    ? 'bg-[#1F7A7A] text-white rounded-br-sm'
                    : 'bg-white text-[#0B2F33] border border-[#E3ECEB] rounded-bl-sm'
                }`}
              >
                <Rich text={m.content} />
              </div>
            </div>
          ))}
          {busy && (
            <div className="flex items-center gap-2 text-[14px] text-[#5F7C7E]">
              <span className="h-4 w-4 rounded-full border-2 border-[#1F7A7A] border-t-transparent animate-spin" />
              {step || (messages.filter((m) => m.role === 'user').length >= 2 ? 'Analyse et recherche d’un médecin…' : 'L’assistant écrit…')}
            </div>
          )}
          {options.length > 0 && !busy && (
            <div className="grid sm:grid-cols-3 gap-2 pt-1">
              {options.map((o) => (
                <button
                  key={o.index}
                  onClick={() => send(String(o.index))}
                  className="text-left bg-white border border-[#5CC4B8] hover:bg-[#DFF1EE] rounded-lg p-3 transition-colors cursor-pointer"
                >
                  <p className="text-[12px] font-semibold text-[#1F7A7A]">Créneau {o.index}</p>
                  <p className="font-semibold text-[#0B2F33]">Dr {o.doctorNom}</p>
                  <p className="text-[14px] text-[#4E6E70]">
                    {fmtDate(o.date)} · {o.heureDebut}
                  </p>
                </button>
              ))}
              <button onClick={() => send('autre')} className="sm:col-span-3 text-[14px] font-semibold text-[#1F7A7A] py-2 hover:underline cursor-pointer">
                Voir d'autres horaires
              </button>
            </div>
          )}
          {stage === 'termine' && robotRdv && !isRobotJobActive(robotJob) && !busy && (
            <div className="flex flex-wrap gap-2 pt-1">
              <button
                onClick={guideFromChat}
                className="h-10 px-3 rounded-md bg-[#0B2F33] hover:bg-[#123F44] text-white text-[14px] font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Icon name="smart_toy" size={18} /> Me guider chez Dr {robotRdv.doctorNom}
              </button>
              <button
                onClick={() => setCalling('guide')}
                className="h-10 px-3 rounded-md border border-[#C9D8D8] bg-white hover:bg-[#F3F8F7] text-[#0B2F33] text-[14px] font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Icon name="mic" size={18} /> Demander par la voix
              </button>
            </div>
          )}
          {error && <p role="alert" className="text-[14px] text-[#B3261E] bg-[#FCEDEC] border border-[#F2C4C1] rounded-md px-3.5 py-2.5">{error}</p>}
          <div ref={endRef} />
        </div>

        <form
          className="p-3 border-t border-[#E3ECEB] flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            send()
          }}
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            disabled={busy}
            dir="auto"
            placeholder={stage === 'termine' ? (robotRdv ? 'Écrivez « guide-moi » pour être accompagné par le robot' : 'Rendez-vous pris — démarrez une nouvelle consultation') : stage === 'choix' ? 'Numéro du créneau ou « autre »' : 'Décrivez vos symptômes…'}
            className="flex-1 h-12 px-4 rounded-md border border-[#C9D8D8] focus:border-[#1F7A7A] outline-none text-[15px] text-[#0B2F33] disabled:bg-[#F3F8F7]"
          />
          <button
            type="submit"
            disabled={busy || !input.trim()}
            className="h-12 w-12 rounded-md bg-[#1F7A7A] hover:bg-[#186464] text-white flex items-center justify-center disabled:opacity-50 cursor-pointer"
            aria-label="Envoyer"
          >
            <Icon name="send" size={20} />
          </button>
        </form>
      </section>

      {calling && (
        <VoiceCall
          sessionId={sessionId}
          purpose={calling === 'guide' ? 'guide' : ''}
          robotJob={robotJob}
          onRobot={setRobotJob}
          onState={applyView}
          onClose={() => {
            setCalling(false)
            loadRdvs()
          }}
        />
      )}

      {/* Mes rendez-vous */}
      <aside className="space-y-3">
        <h2 className="text-[18px] font-semibold text-[#0B2F33] flex items-center gap-2">
          <Icon name="calendar_month" size={20} className="text-[#1F7A7A]" /> Mes rendez-vous
        </h2>
        <RobotGuide rdv={robotRdv} job={robotJob} onJob={setRobotJob} onVoice={() => setCalling('guide')} />
        {rdvs === null && <p className="text-[14px] text-[#5F7C7E]">Chargement…</p>}
        {rdvs && upcoming.length === 0 && <p className="text-[14px] text-[#5F7C7E]">Aucun rendez-vous à venir.</p>}
        {upcoming.map((r) => {
          const [label, cls] = STATUT[r.statut] || STATUT.EN_ATTENTE
          return (
            <div key={r.id} className="bg-white border border-[#E3ECEB] rounded-lg p-4 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-[#0B2F33]">Dr {r.doctorNom}</p>
                <span className={`text-[12px] font-semibold px-2 py-0.5 rounded ${cls}`}>{label}</span>
              </div>
              <p className="text-[14px] text-[#0B2F33]">
                {fmtDate(r.date)} · {r.heureDebut} – {r.heureFin}
              </p>
              <p className="text-[13px] text-[#5F7C7E] line-clamp-3">{r.motif}</p>
              <button onClick={() => cancel(r)} className="text-[13px] font-semibold text-[#B3261E] hover:underline cursor-pointer">
                Annuler
              </button>
            </div>
          )
        })}
      </aside>
    </div>
  )
}

export default PatientAssistantPage

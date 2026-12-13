import React, { useEffect, useRef, useState } from 'react'
import { Icon } from './ui/Icon'
import { VoiceClient } from '@/lib/voiceClient'

// Appel vocal avec l'assistant (Gemini Live côté service IA). Le patient peut parler
// en derja tunisienne, en français ou en anglais.

const JOURS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.']
const fmtDate = (iso) => {
  if (!iso) return ''
  const d = new Date(`${iso}T00:00:00`)
  return `${JOURS[d.getDay()]} ${iso.slice(8)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
}
const isArabic = (s) => /[؀-ۿ]/.test(s || '')
const fmtTimer = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`

// Langue de l'appel : choisie par le patient, mémorisée pour les appels suivants
const LANGUES = [
  { key: 'derja', label: 'Derja' },
  { key: 'fr', label: 'Français' },
  { key: 'en', label: 'English' },
]
const LANGUE_KEY = 'voice.langue'
const savedLangue = () => {
  const v = localStorage.getItem(LANGUE_KEY)
  return LANGUES.some((l) => l.key === v) ? v : ''
}

const STATUS_LABEL = {
  connecting: 'Connexion…',
  ready: 'En ligne',
  ended: 'Appel terminé',
}

export function VoiceCall({ sessionId, onClose, onState, onRobot, purpose, robotJob }) {
  const [status, setStatus] = useState('connecting')
  const [error, setError] = useState('')
  const [muted, setMuted] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const [transcript, setTranscript] = useState([])
  const [view, setView] = useState(null)
  const [elapsed, setElapsed] = useState(0)
  const clientRef = useRef(null)
  const endRef = useRef(null)
  const onStateRef = useRef(onState)
  const onRobotRef = useRef(onRobot)
  const [robot, setRobot] = useState(null)
  const [thinking, setThinking] = useState(false)
  const [langue, setLangue] = useState(savedLangue)
  const langueInit = useRef(langue)
  useEffect(() => {
    onStateRef.current = onState
    onRobotRef.current = onRobot
  })

  useEffect(() => {
    const client = new VoiceClient({
      sessionId,
      purpose,
      langue: langueInit.current,
      onEvent: (type, payload) => {
        if (type === 'status') setStatus(payload)
        else if (type === 'langue') {
          setLangue(payload)
          localStorage.setItem(LANGUE_KEY, payload)
        }
        else if (type === 'speaking') setSpeaking(payload)
        else if (type === 'thinking') setThinking(payload)
        else if (type === 'error') setError(payload.detail)
        else if (type === 'transcript') {
          setTranscript((list) => {
            const last = list[list.length - 1]
            // Les transcriptions arrivent par fragments : on fusionne les fragments consécutifs d'un même rôle.
            if (last && last.role === payload.role) {
              return [...list.slice(0, -1), { ...last, text: last.text + payload.text }]
            }
            return [...list, { role: payload.role, text: payload.text }]
          })
        } else if (type === 'state') {
          setView(payload)
          onStateRef.current?.(payload)
        } else if (type === 'robot') {
          const { type: _t, ...job } = payload
          setRobot(job)
          onRobotRef.current?.(job)
        }
      },
    })
    clientRef.current = client
    client.start()
    return () => client.stop()
  }, [sessionId, purpose])

  useEffect(() => {
    if (status !== 'ready') return
    const id = setInterval(() => setElapsed((s) => s + 1), 1000)
    return () => clearInterval(id)
  }, [status])

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' })
  }, [transcript, view])

  const ended = status === 'ended'
  const options = (!ended && view?.stage === 'choix' && view?.options) || []
  const rdv = view?.stage === 'termine' ? view?.rendez_vous : null

  function toggleMute() {
    const next = !muted
    setMuted(next)
    clientRef.current?.setMuted(next)
  }

  function chooseLangue(key) {
    setLangue(key)
    localStorage.setItem(LANGUE_KEY, key)
    clientRef.current?.setLangue(key)
  }

  function hangUp() {
    clientRef.current?.stop()
    onClose?.()
  }

  return (
    <div className="fixed inset-0 z-50 bg-[#0B2F33]/60 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Appel avec l'assistant">
      <div className="w-full max-w-lg bg-white rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <header className="bg-[#0B2F33] text-white px-5 py-5 flex flex-col items-center gap-2">
          <div className={`relative h-16 w-16 rounded-full bg-[#1F7A7A] flex items-center justify-center ${speaking ? 'ring-4 ring-[#5CC4B8]/60' : ''}`}>
            {speaking && <span className="absolute inset-0 rounded-full bg-[#5CC4B8]/40 animate-ping" />}
            <Icon name="smart_toy" size={32} />
          </div>
          <p className="font-semibold text-[17px]">Assistant d'orientation</p>
          <p className="text-[13px] text-[#9FD6CF] flex items-center gap-2">
            {status === 'connecting' && <span className="h-3 w-3 rounded-full border-2 border-[#9FD6CF] border-t-transparent animate-spin" />}
            {status === 'ready' && <span className="h-2 w-2 rounded-full bg-[#5CC4B8]" />}
            {STATUS_LABEL[status] || status}
            {status === 'ready' && <span className="tabular-nums">· {fmtTimer(elapsed)}</span>}
            {status === 'ready' && (thinking ? ' · l’agent réfléchit…' : speaking ? ' · l’assistant parle' : muted ? ' · micro coupé' : ' · à vous de parler')}
            {status === 'ready' && thinking && <span className="h-3 w-3 rounded-full border-2 border-[#9FD6CF] border-t-transparent animate-spin" />}
          </p>
          <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Langue de l'appel">
            {LANGUES.map((l) => (
              <button
                key={l.key}
                type="button"
                role="radio"
                aria-checked={langue === l.key}
                onClick={() => chooseLangue(l.key)}
                className={`px-3 py-1 rounded-full text-[12px] font-semibold transition-colors cursor-pointer ${
                  langue === l.key ? 'bg-[#5CC4B8] text-[#0B2F33]' : 'bg-white/10 text-[#9FD6CF] hover:bg-white/20'
                }`}
              >
                {l.label}
              </button>
            ))}
          </div>
        </header>

        <div className="flex-1 overflow-y-auto p-4 space-y-2 bg-[#F6FAF9] min-h-[200px]">
          {transcript.length === 0 && !error && (
            <p className="text-center text-[14px] text-[#5F7C7E] py-6">
              {status === 'ready' ? 'Parlez : décrivez ce qui ne va pas.' : 'Préparation du micro…'}
            </p>
          )}
          {transcript.map((t, i) => (
            <div key={i} className={`flex ${t.role === 'user' ? 'justify-end' : 'justify-start'}`}>
              <p
                dir={isArabic(t.text) ? 'rtl' : 'ltr'}
                className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-[14px] leading-relaxed ${
                  t.role === 'user' ? 'bg-[#1F7A7A] text-white rounded-br-sm' : 'bg-white text-[#0B2F33] border border-[#E3ECEB] rounded-bl-sm'
                }`}
              >
                {t.text}
              </p>
            </div>
          ))}

          {options.length > 0 && (
            <div className="grid sm:grid-cols-2 gap-2 pt-1">
              {options.map((o) => (
                <button
                  key={o.index}
                  onClick={() => clientRef.current?.choose(o.index)}
                  className="text-left bg-white border border-[#5CC4B8] hover:bg-[#DFF1EE] rounded-lg p-3 transition-colors cursor-pointer"
                >
                  <p className="text-[12px] font-semibold text-[#1F7A7A]">Créneau {o.index}</p>
                  <p className="font-semibold text-[#0B2F33]">Dr {o.doctorNom}</p>
                  <p className="text-[14px] text-[#4E6E70]">
                    {fmtDate(o.date)} · {o.heureDebut}
                  </p>
                </button>
              ))}
            </div>
          )}

          {rdv && (
            <div className="bg-[#DFF1EE] border border-[#5CC4B8] rounded-lg p-3 text-[#0B2F33]">
              <p className="font-semibold flex items-center gap-1.5">
                <Icon name="check_circle" size={18} className="text-[#1F7A7A]" /> Rendez-vous réservé
              </p>
              <p className="text-[14px]">
                Dr {rdv.doctorNom} · {fmtDate(rdv.date)} · {rdv.heureDebut}
              </p>
            </div>
          )}

          {(robotJob || robot) && (
            <div className="bg-[#FFF6E5] border border-[#F1D9A6] rounded-lg p-3 text-[#0B2F33]">
              <p className="font-semibold flex items-center gap-1.5">
                <Icon name="smart_toy" size={18} className="text-[#8A5A00]" /> Robot guide demandé
              </p>
              <p className="text-[14px]">{(robotJob || robot).text}</p>
            </div>
          )}

          {error && (
            <p role="alert" className="text-[14px] text-[#B3261E] bg-[#FCEDEC] border border-[#F2C4C1] rounded-md px-3.5 py-2.5">
              {error}
            </p>
          )}
          <div ref={endRef} />
        </div>

        <footer className="p-4 border-t border-[#E3ECEB] flex items-center justify-center gap-4">
          {!ended ? (
            <>
              <button
                onClick={toggleMute}
                disabled={status !== 'ready'}
                className={`h-12 w-12 rounded-full flex items-center justify-center border transition-colors cursor-pointer disabled:opacity-50 ${
                  muted ? 'bg-[#0B2F33] text-white border-[#0B2F33]' : 'bg-white text-[#0B2F33] border-[#C9D8D8] hover:bg-[#F3F8F7]'
                }`}
                aria-label={muted ? 'Réactiver le micro' : 'Couper le micro'}
                aria-pressed={muted}
              >
                <Icon name={muted ? 'mic_off' : 'mic'} size={22} />
              </button>
              <button
                onClick={hangUp}
                className="h-12 px-5 rounded-full bg-[#B3261E] hover:bg-[#93201A] text-white font-semibold flex items-center gap-2 cursor-pointer"
              >
                <Icon name="call_end" size={22} /> Raccrocher
              </button>
            </>
          ) : (
            <button onClick={onClose} className="h-11 px-6 rounded-md bg-[#1F7A7A] hover:bg-[#186464] text-white font-semibold cursor-pointer">
              Fermer
            </button>
          )}
        </footer>
      </div>
    </div>
  )
}

export default VoiceCall

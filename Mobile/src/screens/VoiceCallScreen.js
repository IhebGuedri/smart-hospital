import { useAudioRecorder } from '@siteed/audio-studio'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Platform, Pressable, ScrollView, Text, View } from 'react-native'
import { AudioContext, AudioManager } from 'react-native-audio-api'
import { voiceWsUrl } from '../api'
import { C, isArabic, s } from '../theme'

// Appel vocal avec l'assistant : le service IA relaie le flux vers Gemini Live.
// Protocole WS /voice/ws :
//   client → {"type":"start",token,session_id} · binaire PCM16 LE mono 16 kHz (~40 ms) · {"type":"choose",index} · {"type":"stop"}
//   serveur → {"type":"ready"} · binaire PCM16 24 kHz · transcript · state · interrupted · error

const IN_RATE = 16000
const OUT_RATE = 24000
const FRAME_MS = 40

const JOURS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.']
const fmt = (o) => {
  const d = new Date(`${o.date}T00:00:00`)
  return `${JOURS[d.getDay()]} ${o.date.slice(8)}/${o.date.slice(5, 7)} · ${o.heureDebut}`
}

function base64ToBytes(b64) {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

// Lecture sans trous : chaque tampon PCM 24 kHz est programmé juste après le précédent.
function createPlayer() {
  const ctx = new AudioContext({ sampleRate: OUT_RATE })
  const sources = new Set()
  let nextTime = 0
  return {
    play(arrayBuffer) {
      const pcm = new Int16Array(arrayBuffer, 0, arrayBuffer.byteLength >> 1)
      if (!pcm.length) return
      const f32 = new Float32Array(pcm.length)
      for (let i = 0; i < pcm.length; i++) f32[i] = pcm[i] / 32768
      const buf = ctx.createBuffer(1, f32.length, OUT_RATE)
      buf.copyToChannel(f32, 0)
      const src = ctx.createBufferSource()
      src.buffer = buf
      src.connect(ctx.destination)
      const now = ctx.currentTime
      if (nextTime < now + 0.02) nextTime = now + 0.06 // petite marge au (re)démarrage
      src.start(nextTime)
      nextTime += buf.duration
      sources.add(src)
      src.onended = () => sources.delete(src)
    },
    // Le patient coupe la parole : on vide la file immédiatement
    flush() {
      for (const src of sources) {
        try {
          src.onended = null
          src.stop()
        } catch {}
      }
      sources.clear()
      nextTime = 0
    },
    get speaking() {
      return sources.size > 0
    },
    close() {
      this.flush()
      ctx.close().catch(() => {})
    },
  }
}

export function VoiceCallScreen({ session, sessionId, onClose, onUnauthorized, onBooked }) {
  const [status, setStatus] = useState('connecting') // connecting | live | ended | error
  const [error, setError] = useState('')
  const [lines, setLines] = useState([])
  const [view, setView] = useState({})
  const [muted, setMuted] = useState(false)
  const [elapsed, setElapsed] = useState(0)

  const ws = useRef(null)
  const player = useRef(null)
  const mutedRef = useRef(false)
  const closed = useRef(false)
  const booked = useRef(false)
  const scroll = useRef(null)
  const { startRecording, stopRecording } = useAudioRecorder()

  const send = (obj) => {
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify(obj))
  }

  const addTranscript = (role, text) => {
    if (!text) return
    setLines((ls) => {
      const last = ls[ls.length - 1]
      // Gemini envoie la transcription par morceaux : on prolonge la dernière ligne du même locuteur
      if (last && last.role === role) return [...ls.slice(0, -1), { role, text: last.text + text }]
      return [...ls, { role, text }]
    })
  }

  const startMic = useCallback(async () => {
    await startRecording({
      sampleRate: IN_RATE,
      channels: 1,
      encoding: 'pcm_16bit',
      interval: FRAME_MS,
      keepAwake: true,
      output: { primary: { enabled: false } }, // flux uniquement, pas de fichier
      ios: { audioSession: { category: 'PlayAndRecord', mode: 'VoiceChat', categoryOptions: ['DefaultToSpeaker', 'AllowBluetooth'] } },
      android: { audioFocusStrategy: 'communication', audioSource: 'mic' },
      onAudioStream: async (e) => {
        if (mutedRef.current || ws.current?.readyState !== WebSocket.OPEN) return
        const data = e.data
        if (typeof data === 'string') {
          const bytes = base64ToBytes(data)
          ws.current.send(bytes.buffer)
        } else if (data instanceof Int16Array) {
          ws.current.send(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength))
        } else if (data instanceof Float32Array) {
          const pcm = new Int16Array(data.length)
          for (let i = 0; i < data.length; i++) pcm[i] = Math.max(-1, Math.min(1, data[i])) * 0x7fff
          ws.current.send(pcm.buffer)
        }
      },
    })
  }, [startRecording])

  const teardown = useCallback(async () => {
    if (closed.current) return
    closed.current = true
    send({ type: 'stop' })
    try {
      await stopRecording()
    } catch {}
    try {
      ws.current?.close()
    } catch {}
    player.current?.close()
    player.current = null
  }, [stopRecording])

  useEffect(() => {
    let cancelled = false

    async function begin() {
      const perm = await AudioManager.requestRecordingPermissions()
      if (perm !== 'Granted') {
        setStatus('error')
        setError('Autorisez le micro dans les réglages pour appeler l’assistant.')
        return
      }
      try {
        // Session « appel » : annulation d'écho matérielle, haut-parleur
        AudioManager.setSystemOptions({
          ios: { category: 'playAndRecord', mode: 'voiceChat', options: ['defaultToSpeaker', 'allowBluetoothHFP'] },
          android: Platform.Version >= 31 ? { mode: 'inCommunication', communicationDevice: 'speaker' } : undefined,
        })
      } catch {}
      if (cancelled) return

      player.current = createPlayer()
      const sock = new WebSocket(voiceWsUrl())
      sock.binaryType = 'arraybuffer'
      ws.current = sock

      sock.onopen = () => sock.send(JSON.stringify({ type: 'start', token: session.token, session_id: sessionId }))
      sock.onmessage = async (ev) => {
        if (typeof ev.data !== 'string') {
          player.current?.play(ev.data)
          return
        }
        let msg
        try {
          msg = JSON.parse(ev.data)
        } catch {
          return
        }
        switch (msg.type) {
          case 'ready':
            setStatus('live')
            try {
              await startMic()
            } catch (e) {
              setStatus('error')
              setError(`Micro indisponible : ${e?.message || e}`)
              teardown()
            }
            break
          case 'transcript':
            addTranscript(msg.role === 'user' ? 'user' : 'assistant', msg.text)
            break
          case 'state': {
            const { type, ...rest } = msg
            setView((v) => ({ ...v, ...rest }))
            if (rest.rendez_vous && !booked.current) {
              booked.current = true
              onBooked?.(rest.rendez_vous)
            }
            break
          }
          case 'interrupted':
            player.current?.flush()
            break
          case 'error':
            if (msg.status === 401) {
              teardown()
              onUnauthorized?.()
              return
            }
            setError(typeof msg.detail === 'string' ? msg.detail : msg.message || 'Erreur pendant l’appel.')
            break
        }
      }
      sock.onerror = () => {
        if (closed.current) return
        setError(`Service vocal injoignable (${voiceWsUrl()}).`)
      }
      sock.onclose = () => {
        if (closed.current) return
        teardown()
        setStatus((st) => (st === 'connecting' ? 'error' : 'ended'))
      }
    }

    begin()
    return () => {
      cancelled = true
      teardown()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (status !== 'live') return
    const t = setInterval(() => setElapsed((x) => x + 1), 1000)
    return () => clearInterval(t)
  }, [status])

  useEffect(() => {
    setTimeout(() => scroll.current?.scrollToEnd({ animated: true }), 50)
  }, [lines, view])

  function toggleMute() {
    mutedRef.current = !mutedRef.current
    setMuted(mutedRef.current)
  }

  async function hangUp() {
    await teardown()
    onClose()
  }

  const options = view.options || []
  const rdv = view.rendez_vous
  const clock = `${String(Math.floor(elapsed / 60)).padStart(2, '0')}:${String(elapsed % 60).padStart(2, '0')}`
  const statusText = {
    connecting: 'Connexion à l’assistant…',
    live: `En ligne · ${clock}`,
    ended: 'Appel terminé',
    error: 'Appel impossible',
  }[status]

  return (
    <View style={{ flex: 1, backgroundColor: C.ink }}>
      <View style={{ alignItems: 'center', paddingTop: 28, paddingBottom: 18, gap: 8 }}>
        <View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: C.teal, alignItems: 'center', justifyContent: 'center', borderWidth: 3, borderColor: status === 'live' ? C.mint : 'transparent' }}>
          <Text style={{ fontSize: 38 }}>🩺</Text>
        </View>
        <Text style={{ color: '#fff', fontSize: 20, fontWeight: '700' }}>Assistant de l’hôpital</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          {status === 'connecting' && <ActivityIndicator color={C.mint} size="small" />}
          <Text style={{ color: '#B8D3D1', fontSize: 14 }}>{statusText}</Text>
        </View>
        <Text style={{ color: '#7FA3A3', fontSize: 12 }}>Parlez en derja, en français ou en anglais</Text>
      </View>

      <ScrollView ref={scroll} style={{ flex: 1, backgroundColor: C.bg, borderTopLeftRadius: 18, borderTopRightRadius: 18 }} contentContainerStyle={{ padding: 16, gap: 8 }}>
        {lines.length === 0 && status !== 'error' && <Text style={[s.p, { textAlign: 'center' }]}>La transcription de l’appel s’affichera ici.</Text>}
        {lines.map((l, i) => (
          <View key={i} style={{ alignSelf: l.role === 'user' ? 'flex-end' : 'flex-start', maxWidth: '86%', backgroundColor: l.role === 'user' ? '#DFF1EE' : '#fff', borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, borderWidth: 1, borderColor: '#E3ECEB' }}>
            <Text style={[{ color: C.ink, fontSize: 15, lineHeight: 21 }, isArabic(l.text) && { textAlign: 'right', writingDirection: 'rtl' }]}>{l.text}</Text>
          </View>
        ))}

        {options.length > 0 && !rdv && (
          <View style={{ gap: 8, marginTop: 6 }}>
            <Text style={s.label}>Créneaux proposés — touchez pour choisir</Text>
            {options.map((o) => (
              <Pressable key={o.index} onPress={() => send({ type: 'choose', index: o.index })} style={[s.card, { padding: 14, borderColor: C.mint, flexDirection: 'row', alignItems: 'center', gap: 12 }]}>
                <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: C.teal, alignItems: 'center', justifyContent: 'center' }}>
                  <Text style={{ color: '#fff', fontWeight: '700' }}>{o.index}</Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '700', color: C.ink }}>Dr {o.doctorNom}</Text>
                  <Text style={s.p}>{fmt(o)} – {o.heureFin}</Text>
                </View>
              </Pressable>
            ))}
          </View>
        )}

        {rdv && (
          <View style={[s.card, { borderColor: C.mint, gap: 4, marginTop: 6 }]}>
            <Text style={{ color: C.teal, fontWeight: '700' }}>✓ Rendez-vous confirmé</Text>
            {rdv.doctorNom ? <Text style={{ color: C.ink, fontWeight: '700' }}>Dr {rdv.doctorNom}</Text> : null}
            {rdv.date ? <Text style={s.p}>{fmt(rdv)}{rdv.heureFin ? ` – ${rdv.heureFin}` : ''}</Text> : null}
          </View>
        )}

        {error ? <Text style={s.error}>{error}</Text> : null}
      </ScrollView>

      <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 36, paddingVertical: 20, backgroundColor: C.bg }}>
        {status === 'live' && (
          <Pressable onPress={toggleMute} style={{ alignItems: 'center', gap: 4 }}>
            <View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: muted ? C.ink : '#fff', borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ fontSize: 24 }}>{muted ? '🔇' : '🎙️'}</Text>
            </View>
            <Text style={{ fontSize: 12, color: C.muted }}>{muted ? 'Micro coupé' : 'Micro'}</Text>
          </Pressable>
        )}
        <Pressable onPress={hangUp} style={{ alignItems: 'center', gap: 4 }}>
          <View style={{ width: 68, height: 68, borderRadius: 34, backgroundColor: status === 'ended' || status === 'error' ? C.teal : C.danger, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ fontSize: 26, color: '#fff' }}>{status === 'ended' || status === 'error' ? '↩' : '📞'}</Text>
          </View>
          <Text style={{ fontSize: 12, color: C.muted }}>{status === 'ended' || status === 'error' ? 'Retour au chat' : 'Raccrocher'}</Text>
        </Pressable>
      </View>
    </View>
  )
}

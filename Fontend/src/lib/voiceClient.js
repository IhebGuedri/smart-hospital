import { ensureAccessToken } from '@/lib/api'

// Client de l'appel vocal (WS /ai/voice/ws, relayé vers Gemini Live par le service IA).
// Protocole :
//   client -> {"type":"start","token","session_id"} puis trames binaires PCM16 LE mono 16 kHz (~40 ms),
//             {"type":"choose","index":n}, {"type":"stop"}
//   serveur -> {"type":"ready"}, binaire PCM16 LE 24 kHz, {"type":"transcript","role","text"},
//             {"type":"state",...}, {"type":"robot",...demande de guidage}, {"type":"interrupted"}, {"type":"error","detail"}

const IN_RATE = 16000
const OUT_RATE = 24000
const FRAME_MS = 40

export function voiceSocketUrl() {
  const base = import.meta.env.VITE_AI_WS_URL
  if (base) return `${base.replace(/\/$/, '')}/voice/ws`
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws'
  return `${proto}://${window.location.host}/ai/voice/ws`
}

/**
 * @param {{ sessionId: string, onEvent: (type: string, payload?: any) => void }} opts
 * Événements émis : status ('connecting'|'ready'|'ended'), transcript {role,text}, state {...},
 * speaking (bool), error {detail}.
 */
export class VoiceClient {
  constructor({ sessionId, onEvent, purpose, langue }) {
    this.sessionId = sessionId
    this.langue = langue || '' // 'derja' | 'fr' | 'en' : langue choisie avant l'appel (verrouillée côté serveur)
    this.purpose = purpose || '' // 'guide' : appel ouvert pour demander le robot guide
    this.onEvent = onEvent || (() => {})
    this.ws = null
    this.ready = false
    this.closed = false
    this.muted = false
    this.stream = null
    this.inCtx = null
    this.outCtx = null
    this.worklet = null
    this.sources = new Set()
    this.nextTime = 0
    this.leftover = null // octet impair reçu en fin de trame
  }

  emit(type, payload) {
    if (!this.closed || type === 'status') this.onEvent(type, payload)
  }

  async start() {
    this.emit('status', 'connecting')
    try {
      // Lecture 24 kHz : contexte dédié pour éviter un rééchantillonnage manuel.
      this.outCtx = new AudioContext({ sampleRate: OUT_RATE })
      await this.startMicrophone()
      if (this.closed) return this.cleanup()
      const token = await ensureAccessToken()
      if (this.closed) return this.cleanup()
      this.connect(token)
    } catch (e) {
      if (this.closed) return this.cleanup()
      const detail =
        e?.name === 'NotAllowedError'
          ? 'Accès au micro refusé. Autorisez le micro pour appeler.'
          : e?.name === 'NotFoundError'
            ? 'Aucun micro détecté.'
            : e?.message || "Impossible de démarrer l'appel."
      this.emit('error', { detail })
      this.stop(false)
    }
  }

  async startMicrophone() {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    })
    this.inCtx = new AudioContext()
    await this.inCtx.audioWorklet.addModule('/pcm-worklet.js')
    const source = this.inCtx.createMediaStreamSource(this.stream)
    this.worklet = new AudioWorkletNode(this.inCtx, 'pcm-capture', {
      numberOfInputs: 1,
      numberOfOutputs: 0,
      channelCount: 1,
      processorOptions: { targetRate: IN_RATE, frameMs: FRAME_MS },
    })
    this.worklet.port.onmessage = (e) => {
      if (this.ready && this.ws?.readyState === WebSocket.OPEN) this.ws.send(e.data)
    }
    source.connect(this.worklet)
    await Promise.all([this.inCtx.resume(), this.outCtx.resume()])
  }

  connect(token) {
    const ws = new WebSocket(voiceSocketUrl())
    ws.binaryType = 'arraybuffer'
    this.ws = ws
    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: 'start',
          token,
          session_id: this.sessionId,
          purpose: this.purpose,
          ...(this.langue ? { langue: this.langue } : {}),
        })
      )
    }
    ws.onmessage = (e) => {
      if (typeof e.data !== 'string') return this.play(e.data)
      let msg
      try {
        msg = JSON.parse(e.data)
      } catch {
        return
      }
      switch (msg.type) {
        case 'ready':
          this.ready = true
          this.emit('status', 'ready')
          break
        case 'transcript':
          if (msg.text) this.emit('transcript', { role: msg.role === 'user' ? 'user' : 'assistant', text: msg.text })
          break
        case 'state':
          this.emit('state', msg)
          break
        case 'robot':
          this.emit('robot', msg)
          break
        case 'langue':
          this.emit('langue', msg.langue)
          break
        case 'thinking':
          this.emit('thinking', !!msg.on)
          break
        case 'interrupted':
          this.flushPlayback()
          break
        case 'error':
          this.emit('error', { detail: msg.detail || 'Erreur pendant l’appel.' })
          break
        default:
          break
      }
    }
    ws.onerror = () => {} // le détail est remonté par onclose
    ws.onclose = (e) => {
      if (this.closed) return
      if (!this.ready || e.code !== 1000) {
        this.emit('error', { detail: e.reason || (this.ready ? 'Appel interrompu.' : 'Connexion au service vocal impossible.') })
      }
      this.stop(false)
    }
  }

  play(buffer) {
    if (!this.outCtx || this.closed) return
    let bytes = new Uint8Array(buffer)
    if (this.leftover !== null) {
      const merged = new Uint8Array(bytes.length + 1)
      merged[0] = this.leftover
      merged.set(bytes, 1)
      bytes = merged
      this.leftover = null
    }
    if (bytes.length % 2) {
      this.leftover = bytes[bytes.length - 1]
      bytes = bytes.subarray(0, bytes.length - 1)
    }
    const count = bytes.length / 2
    if (!count) return
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
    const audio = this.outCtx.createBuffer(1, count, OUT_RATE)
    const ch = audio.getChannelData(0)
    for (let i = 0; i < count; i++) ch[i] = view.getInt16(i * 2, true) / 0x8000

    const src = this.outCtx.createBufferSource()
    src.buffer = audio
    src.connect(this.outCtx.destination)
    const now = this.outCtx.currentTime
    if (this.nextTime < now + 0.02) this.nextTime = now + 0.06 // petite marge anti-coupure au redémarrage
    src.start(this.nextTime)
    this.nextTime += audio.duration
    this.sources.add(src)
    if (this.sources.size === 1) this.emit('speaking', true)
    src.onended = () => {
      this.sources.delete(src)
      if (this.sources.size === 0) this.emit('speaking', false)
    }
  }

  flushPlayback() {
    for (const src of this.sources) {
      src.onended = null
      try {
        src.stop()
      } catch {
        // déjà arrêtée
      }
    }
    this.sources.clear()
    this.nextTime = 0
    this.leftover = null
    this.emit('speaking', false)
  }

  setMuted(muted) {
    this.muted = muted
    // Piste désactivée = silence envoyé : le flux reste continu pour la détection de parole côté serveur.
    this.stream?.getAudioTracks().forEach((t) => (t.enabled = !muted))
  }

  setLangue(langue) {
    this.langue = langue
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ type: 'langue', langue }))
  }

  choose(index) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify({ type: 'choose', index }))
  }

  stop(notifyServer = true) {
    if (this.closed) return
    if (notifyServer && this.ws?.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify({ type: 'stop' }))
      } catch {
        // ignore
      }
    }
    this.closed = true
    this.cleanup()
    this.emit('status', 'ended')
  }

  cleanup() {
    this.ready = false
    this.flushPlayback()
    if (this.worklet) {
      this.worklet.port.onmessage = null
      this.worklet.disconnect()
      this.worklet = null
    }
    this.stream?.getTracks().forEach((t) => t.stop())
    this.stream = null
    this.inCtx?.close().catch(() => {})
    this.outCtx?.close().catch(() => {})
    this.inCtx = this.outCtx = null
    if (this.ws) {
      const ws = this.ws
      ws.onmessage = ws.onerror = ws.onclose = null
      // Laisse partir le {"type":"stop"} avant la fermeture.
      setTimeout(() => ws.readyState <= WebSocket.OPEN && ws.close(1000), 200)
      this.ws = null
    }
  }
}

import AsyncStorage from '@react-native-async-storage/async-storage'
import { Platform } from 'react-native'
import EventSource from 'react-native-sse'
import { AI_URL, SPRING_URL } from './config'

const SESSION_KEY = 'hopital.session'

export class ApiError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

async function request(url, { token, timeoutMs = 30000, ...options } = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  let res
  try {
    res = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        ...(options.body && !(options.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      },
    })
  } catch (e) {
    throw new ApiError(0, e.name === 'AbortError' ? 'Le serveur met trop de temps à répondre.' : `Serveur injoignable (${url.split('/').slice(0, 3).join('/')}).`)
  } finally {
    clearTimeout(timer)
  }
  const text = await res.text()
  let data = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = text
  }
  if (!res.ok) {
    const msg = (data && (data.detail || data.message)) || `Erreur ${res.status}`
    throw new ApiError(res.status, typeof msg === 'string' ? msg : JSON.stringify(msg))
  }
  return data
}

// ---------- OCR (service IA)
export async function scanCin(asset) {
  const form = new FormData()
  if (Platform.OS === 'web' && asset.file) {
    form.append('image', asset.file, asset.file.name || 'cin.jpg')
  } else {
    form.append('image', { uri: asset.uri, name: asset.fileName || 'cin.jpg', type: asset.mimeType || 'image/jpeg' })
  }
  // Premier scan : le service charge YOLO + PaddleOCR, ça peut prendre ~40 s.
  return request(`${AI_URL}/ocr/cin`, { method: 'POST', body: form, timeoutMs: 120000 })
}

// ---------- Auth patient (Spring) : connexion ou création à partir de la CIN
export async function authWithCin(fields) {
  return request(`${SPRING_URL}/auth/patient/cin`, { method: 'POST', body: JSON.stringify(fields) })
}

// ---------- Chat (agent LangGraph)
export const sendChat = (token, sessionId, message) =>
  request(`${AI_URL}/chat`, { method: 'POST', token, body: JSON.stringify({ session_id: sessionId, message }), timeoutMs: 120000 })

const parseJson = (raw) => {
  try {
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

// Version streamée (SSE) de /chat : POST /chat/stream.
// Événements serveur : token {t} · step {node,label} · done (même JSON que /chat) · error {status,detail} · ping.
// Renvoie une promesse résolue avec le payload `done` ; `.close()` interrompt le flux.
// L'erreur rejetée porte `received` (au moins un événement reçu) pour décider d'un repli sur sendChat.
export function streamChat(token, sessionId, message, { onToken, onStep } = {}) {
  let es
  let received = false
  let settled = false
  let watchdog
  const promise = new Promise((resolve, reject) => {
    const finish = (fn, value) => {
      if (settled) return
      settled = true
      clearTimeout(watchdog)
      es?.removeAllEventListeners()
      es?.close()
      fn(value)
    }
    const fail = (status, detail) => {
      const err = new ApiError(status, detail)
      err.received = received
      finish(reject, err)
    }
    // Le serveur envoie des `ping` : sans aucun événement pendant 90 s, on abandonne
    // (couvre aussi un flux terminé sans `done`, que react-native-sse ne signale pas).
    const alive = () => {
      received = true
      clearTimeout(watchdog)
      watchdog = setTimeout(() => fail(0, 'Le serveur met trop de temps à répondre.'), 90000)
    }

    es = new EventSource(`${AI_URL}/chat/stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ session_id: sessionId, message }),
      pollingInterval: 0, // pas de reconnexion automatique : un message = une requête
      timeoutBeforeConnection: 0,
    })

    alive()
    received = false
    es.addEventListener('open', alive)
    es.addEventListener('token', (e) => {
      alive()
      const d = parseJson(e.data)
      if (d?.t) onToken?.(d.t)
    })
    es.addEventListener('step', (e) => {
      alive()
      const d = parseJson(e.data)
      if (d) onStep?.(d)
    })
    es.addEventListener('ping', alive)
    es.addEventListener('done', (e) => {
      alive()
      const d = parseJson(e.data)
      if (d) finish(resolve, d)
      else fail(500, 'Réponse illisible du service IA.')
    })
    es.addEventListener('error', (e) => {
      if (e.data !== undefined) {
        // Événement `error` envoyé par le serveur dans le flux
        received = true
        const d = parseJson(e.data) || {}
        return fail(d.status || 500, typeof d.detail === 'string' ? d.detail : JSON.stringify(d.detail ?? 'Erreur du service IA.'))
      }
      if (e.type === 'timeout') return fail(0, 'Le serveur met trop de temps à répondre.')
      if (e.xhrStatus) {
        // Erreur HTTP avant le flux (401, 404, 422…)
        const d = parseJson(e.message)
        const msg = (d && (d.detail || d.message)) || `Erreur ${e.xhrStatus}`
        return fail(e.xhrStatus, typeof msg === 'string' ? msg : JSON.stringify(msg))
      }
      fail(0, e.message || `Serveur injoignable (${AI_URL}).`)
    })
    es.addEventListener('close', () => {
      if (!settled) fail(0, 'Flux interrompu avant la fin de la réponse.')
    })
  })
  promise.close = () => {
    if (settled) return
    settled = true
    clearTimeout(watchdog)
    es?.removeAllEventListeners()
    es?.close()
  }
  return promise
}

// URL WebSocket de l'appel vocal (même hôte que le service IA)
export const voiceWsUrl = () => `${AI_URL.replace(/^http/, 'ws').replace(/\/+$/, '')}/voice/ws`

export const myRendezVous = (token) => request(`${SPRING_URL}/patient/rendez-vous`, { token })
export const cancelRendezVous = (token, id) => request(`${SPRING_URL}/patient/rendez-vous/${id}`, { method: 'DELETE', token })

// ---------- Session locale
export async function saveSession(session) {
  await AsyncStorage.setItem(SESSION_KEY, JSON.stringify(session))
}

export async function loadSession() {
  const raw = await AsyncStorage.getItem(SESSION_KEY)
  if (!raw) return null
  const session = JSON.parse(raw)
  try {
    const { exp } = JSON.parse(atob(session.token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
    if (exp * 1000 <= Date.now()) return null // JWT expiré (1 h) : rescanner
  } catch {
    return null
  }
  return session
}

export const clearSession = () => AsyncStorage.removeItem(SESSION_KEY)

export const newSessionId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

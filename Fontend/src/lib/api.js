import { backendErrorMessage } from "@/lib/errors";

const API_BASE = import.meta.env.VITE_API_URL ?? "";
const TOKEN_KEY = "hospital.accessToken";
const EXPIRES_AT_KEY = "hospital.accessTokenExpiresAt";
const REFRESH_SKEW_MS = 30_000;

let refreshPromise = null;
let sessionAbort = new AbortController();
const SESSION_KEY = "hospital.sessionRevision";
const ENDED_KEY = "hospital.sessionEnded";
const SESSION_EVENT = "hospital:session";
const revision = () => localStorage.getItem(SESSION_KEY);
const newRevision = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), (value) => value.toString(16)).join("-");
const sessionError = () => Object.assign(new Error("Session expired. Please sign in again."), { status: 401 });
export const isSessionEnded = () => localStorage.getItem(ENDED_KEY) === "true";

export function subscribeSession(listener) {
  const onStorage = (event) => {
    if (event.key === SESSION_KEY || event.key === ENDED_KEY || event.key === null) listener();
  };
  window.addEventListener(SESSION_EVENT, listener);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(SESSION_EVENT, listener);
    window.removeEventListener("storage", onStorage);
  };
}

export function getAccessToken() {
  return localStorage.getItem(TOKEN_KEY);
}

/** Returns a non-expired access token (refreshing it if needed), e.g. for the voice WebSocket. */
export async function ensureAccessToken() {
  if (isSessionEnded()) throw sessionError();
  if (tokenExpiresSoon()) await refreshSession();
  const token = getAccessToken();
  if (!token) throw sessionError();
  return token;
}

export function setSession({ accessToken, expiresIn }) {
  saveAccessToken({ accessToken, expiresIn });
  localStorage.setItem(SESSION_KEY, newRevision());
  localStorage.removeItem(ENDED_KEY);
  window.dispatchEvent(new Event(SESSION_EVENT));
}

function saveAccessToken({ accessToken, expiresIn }) {
  if (!accessToken || !Number.isFinite(expiresIn) || expiresIn <= 0) throw new Error("Invalid session response");
  localStorage.setItem(TOKEN_KEY, accessToken);
  localStorage.setItem(EXPIRES_AT_KEY, String(Date.now() + expiresIn));
}

export function clearSession() {
  localStorage.setItem(SESSION_KEY, newRevision());
  localStorage.setItem(ENDED_KEY, "true");
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(EXPIRES_AT_KEY);
  sessionAbort.abort();
  sessionAbort = new AbortController();
  window.dispatchEvent(new Event(SESSION_EVENT));
}

function tokenExpiresSoon() {
  const expiresAt = Number(localStorage.getItem(EXPIRES_AT_KEY) ?? 0);
  return !expiresAt || Date.now() + REFRESH_SKEW_MS >= expiresAt;
}

async function readJson(response) {
  if (response.status === 204) return null;
  const text = await response.text();
  if (!text) return null;
  if (!response.headers.get("content-type")?.includes("application/json")) return text;
  return JSON.parse(text);
}

async function rawApi(path, options = {}) {
  const response = await fetch(`${API_BASE}${path}`, {
    credentials: "include",
    ...options,
    signal: AbortSignal.any([AbortSignal.timeout(options.timeoutMs ?? 15_000), ...(options.signal ? [options.signal] : [])]),
    headers: {
      ...(options.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...options.headers,
    },
  });

  const data = await readJson(response).catch((error) => {
    if (response.ok) throw error;
    return null;
  });
  if (!response.ok) {
    const backendMessage = data?.message ?? data?.code;
    throw Object.assign(new Error(backendErrorMessage(backendMessage)), {
      status: response.status,
      data,
      backendMessage,
    });
  }
  return data;
}

export async function refreshSession(rejectedToken) {
  if (isSessionEnded()) throw sessionError();
  if (rejectedToken && getAccessToken() && rejectedToken !== getAccessToken()) return;
  const started = revision();
  refreshPromise ??= rawApi("/api/auth/refresh", { method: "POST", signal: sessionAbort.signal })
    .then((data) => {
      if (started !== revision() || isSessionEnded()) throw sessionError();
      saveAccessToken(data);
      return data;
    })
    .catch((error) => {
      if (error.status === 401 && started === revision() && !isSessionEnded()) clearSession();
      throw error;
    })
    .finally(() => {
      refreshPromise = null;
    });

  return refreshPromise;
}

const PUBLIC_PATHS = [
  "/api/auth/login/patient",
  "/api/auth/login/staff",
  "/api/auth/register/patient",
  "/api/auth/register/doctor",
  "/api/auth/patient/cin",
];

export async function apiFetch(path, options = {}, retry = true) {
  if (PUBLIC_PATHS.includes(path)) return rawApi(path, options);
  if (isSessionEnded()) throw sessionError();
  
  const started = revision();

  if (tokenExpiresSoon()) {
    await refreshSession();
  }

  const token = getAccessToken();
  try {
    const data = await rawApi(path, {
      ...options,
      signal: AbortSignal.any([sessionAbort.signal, ...(options.signal ? [options.signal] : [])]),
      headers: {
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      },
    });
    if (started !== revision()) throw sessionError();
    return data;
  } catch (error) {
    if (started !== revision()) throw sessionError();
    if (error.status === 401) {
      if (retry) {
        await refreshSession(token);
        return apiFetch(path, options, false);
      }
      clearSession();
    }
    throw error;
  }
}

async function openStream(path, options = {}, retry = true) {
  if (isSessionEnded()) throw sessionError();
  const started = revision();
  if (tokenExpiresSoon()) {
    await refreshSession();
  }

  const token = getAccessToken();
  const connecting = new AbortController();
  const timer = setTimeout(() => connecting.abort(), options.connectTimeoutMs ?? 15_000);
  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      credentials: "include",
      ...options,
      signal: AbortSignal.any([connecting.signal, sessionAbort.signal, ...(options.signal ? [options.signal] : [])]),
      headers: {
        Accept: "text/event-stream",
        ...(typeof options.body === "string" ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers,
      },
    });
  } finally {
    clearTimeout(timer); // Only connection setup is bounded; the stream stays open.
  }

  if (started !== revision()) {
    await response.body?.cancel();
    throw sessionError();
  }
  if (response.status === 401) {
    await response.body?.cancel();
    if (retry) {
      await refreshSession(token);
      return openStream(path, options, false);
    }
    clearSession();
    throw sessionError();
  }
  if (!response.ok) {
    const data = await readJson(response).catch(() => null);
    const backendMessage = data?.message ?? data?.code ?? data?.detail;
    throw Object.assign(new Error(backendErrorMessage(backendMessage)), {
      status: response.status,
      data,
      backendMessage,
    });
  }
  return response;
}

function parseSseBlock(block) {
  let event = "message";
  const dataLines = [];
  for (const line of block.split("\n")) {
    if (!line || line.startsWith(":")) continue;
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") event = value;
    else if (field === "data") dataLines.push(value);
  }
  if (!dataLines.length && event === "message") return null;
  const raw = dataLines.join("\n");
  let data = raw;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    // non-JSON payload: keep the raw string
  }
  return { event, data };
}

/**
 * Server-Sent Events over fetch (works with POST + Authorization header).
 * Usage: for await (const { event, data } of apiStream("/ai/chat/stream", { method: "POST", body })) { ... }
 * The token refresh / 401 retry happens before the first event is yielded.
 */
export async function* apiStream(path, options = {}) {
  const response = await openStream(path, options);
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += value.replace(/\r\n?/g, "\n");
      let sep;
      while ((sep = buffer.indexOf("\n\n")) !== -1) {
        const block = buffer.slice(0, sep);
        buffer = buffer.slice(sep + 2);
        const evt = parseSseBlock(block);
        if (evt) yield evt;
      }
    }
    const tail = parseSseBlock(buffer.trim());
    if (tail) yield tail;
  } finally {
    reader.cancel().catch(() => {});
  }
}

// A logout-only refresh is never persisted or published as a new session.
export async function revokeSession() {
  let token = getAccessToken();
  const needsRefresh = tokenExpiresSoon();
  clearSession();
  if (needsRefresh) token = (await rawApi("/api/auth/refresh", { method: "POST" })).accessToken;
  try {
    await rawApi("/api/auth/logout", { method: "POST", headers: { Authorization: `Bearer ${token}` } });
  } catch (error) {
    if (error.status !== 401 || needsRefresh) throw error;
    token = (await rawApi("/api/auth/refresh", { method: "POST" })).accessToken;
    await rawApi("/api/auth/logout", { method: "POST", headers: { Authorization: `Bearer ${token}` } });
  }
}

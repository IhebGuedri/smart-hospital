import { useMemo, useSyncExternalStore } from 'react'
import { getAccessToken, subscribeSession } from '@/lib/api'

// Lit le payload du JWT (sans vérifier la signature : la vraie vérification reste côté Spring).
function parseToken(token) {
  if (!token) return null
  try {
    const base64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')
    const { role, exp } = JSON.parse(atob(base64))
    if (!exp || exp * 1000 <= Date.now()) return null // jeton expiré = non connecté
    return { role: String(role ?? '').replace(/^ROLE_/, '') }
  } catch {
    return null
  }
}

// Re-render automatiquement à chaque connexion, déconnexion ou expiration de session (même dans un autre onglet).
export function useAuth() {
  const token = useSyncExternalStore(subscribeSession, getAccessToken)
  return useMemo(() => parseToken(token) ?? { role: null }, [token])
}
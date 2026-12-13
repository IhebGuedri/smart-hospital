import { useEffect, useState } from 'react'
import { apiFetch } from '@/lib/api'

/**
 * Loads the profile of the logged-in user (GET /api/me).
 * Not cached on purpose: a module-level cache would show the previous user's name after a re-login.
 */
export function useProfile() {
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()

    apiFetch('/api/me', { signal: controller.signal })
      .then((data) => setProfile(data))
      .catch((err) => {
        if (err.name !== 'AbortError') setError(err.message || 'Profil indisponible.')
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })

    return () => controller.abort()
  }, [])

  return { profile, loading, error }
}
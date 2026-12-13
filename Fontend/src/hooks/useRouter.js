import { useState, useEffect, useCallback } from 'react'

export function useRouter() {
  const getRoute = () => window.location.pathname || '/'

  const [route, setRoute] = useState(getRoute)

  useEffect(() => {
    const handlePopState = () => setRoute(getRoute())
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  const navigate = useCallback((path) => {
    const target = path.startsWith('/') ? path : `/${path}`
    window.history.pushState({}, '', target)
    // Prévient les pages qui lisent la query (?id=…) même quand le pathname ne change pas.
    window.dispatchEvent(new Event('locationchange'))
    setRoute(target.split(/[?#]/)[0]) // la route est le pathname ; la query reste dans window.location
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [])

  return { route, navigate }
}

export default useRouter
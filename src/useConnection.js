import { useCallback, useEffect, useMemo, useState } from 'react'
import { makeRoute } from './globeRenderer'
import edges from './edges.json'

function validLocation(point) {
  return Number.isFinite(point?.lat) && Math.abs(point.lat) <= 90 &&
    Number.isFinite(point?.lon) && Math.abs(point.lon) <= 180
}

function textOrNull(value) {
  return typeof value === 'string' ? value.trim() || null : null
}

async function measure(signal) {
  const start = performance.now()
  const response = await fetch('/api/connection', {
    headers: { Accept: 'application/json' },
    cache: 'no-store',
    credentials: 'omit',
    signal,
  })
  if (!response.ok || !response.headers.get('content-type')?.includes('application/json')) {
    throw new Error('Connection data unavailable')
  }
  const data = await response.json()
  const elapsed = performance.now() - start
  const ms = elapsed < 10 ? Math.round(elapsed * 10) / 10 : Math.round(elapsed)
  const visitor = validLocation(data.visitor) ? {
    lat: data.visitor.lat,
    lon: data.visitor.lon,
    city: textOrNull(data.visitor.city),
    country: textOrNull(data.visitor.country),
  } : null
  const colo = typeof data.colo === 'string' && /^[A-Z]{3}$/.test(data.colo) ? data.colo : null
  const edge = edges[colo] ?? null

  return {
    visitor, edge, colo, ms,
    protocol: textOrNull(data.protocol),
    tls: textOrNull(data.tls),
    preview: response.headers.get('X-Connection-Source') === 'preview',
  }
}

export default function useConnection(expanded) {
  const [connection, setConnection] = useState({ status: 'checking', samples: [] })
  const [revision, setRevision] = useState(0)
  const refresh = useCallback(() => setRevision(value => value + 1), [])

  useEffect(() => {
    let active = true
    let pending
    let timer

    function stop() {
      clearTimeout(timer)
      pending?.abort()
      pending = null
    }

    async function update() {
      stop()
      if (!navigator.onLine) {
        setConnection({ status: 'offline', samples: [] })
        return
      }
      if (document.hidden) {
        setConnection(previous => ({ ...previous, pending: false }))
        return
      }

      const request = new AbortController()
      pending = request
      setConnection(previous => ({ ...previous, pending: true }))
      const timeout = setTimeout(() => request.abort(), 4000)
      try {
        const result = await measure(request.signal)
        if (request !== pending) return
        setConnection(previous => ({
          ...result,
          status: 'connected',
          samples: [...previous.samples, result.ms].slice(-24),
        }))
      } catch {
        if (request !== pending) return
        setConnection({ status: navigator.onLine ? 'unavailable' : 'offline', samples: [] })
      } finally {
        clearTimeout(timeout)
        if (active && request === pending) {
          pending = null
          timer = setTimeout(update, expanded ? 5000 : 60000)
        }
      }
    }

    // Defer the initial check so React's development remount makes a single request.
    timer = setTimeout(update, 0)
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    document.addEventListener('visibilitychange', update)
    return () => {
      active = false
      stop()
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
      document.removeEventListener('visibilitychange', update)
    }
  }, [expanded, revision])

  // Timing updates must not reset a globe the visitor has rotated.
  const { visitor, edge } = connection
  const lat = visitor?.lat
  const lon = visitor?.lon
  const route = useMemo(() => makeRoute(lat == null ? null : { lat, lon }, edge), [lat, lon, edge])
  return { ...connection, refresh, route }
}

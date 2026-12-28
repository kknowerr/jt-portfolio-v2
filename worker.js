import { getAtlasTrace } from './atlasSource.js'
import { enrichTrace } from './atlasEnrichment.js'

const connectionHeaders = {
  'Cache-Control': 'private, no-store',
  'Cross-Origin-Resource-Policy': 'same-origin',
}

function coordinate(value, limit) {
  if (typeof value === 'string' && /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value.trim())) {
    value = Number(value)
  }
  if (!Number.isFinite(value) || Math.abs(value) > limit) return null
  return Math.round(value * 10) / 10
}

function trimmedString(value) {
  if (typeof value !== 'string') return null
  return value.trim() || null
}

export default {
  async fetch(request, { ASSETS }) {
    const url = new URL(request.url)
    if (!['/api/connection', '/api/atlas'].includes(url.pathname)) return ASSETS.fetch(request)
    if (request.method !== 'GET') {
      return new Response(null, {
        status: 405,
        headers: { ...connectionHeaders, Allow: 'GET' },
      })
    }

    const edge = request.cf ?? {}
    const lat = coordinate(edge.latitude, 90)
    const lon = coordinate(edge.longitude, 180)
    if (url.pathname === '/api/atlas') {
      const region = url.searchParams.get('region') || 'auto'
      if (!['auto', 'us', 'eu', 'ap', 'sa'].includes(region)) {
        return new Response(null, { status: 400, headers: connectionHeaders })
      }
      try {
        const trace = await getAtlasTrace({ lat, lon, region, signal: AbortSignal.timeout(13000) })
        if (trace) return Response.json(await enrichTrace(trace), { headers: connectionHeaders })
      } catch { /* Let visitors retry without leaking upstream error details. */ }
      return Response.json({ error: 'No public trace available' }, { status: 503, headers: connectionHeaders })
    }

    const country = trimmedString(edge.country)?.toUpperCase()
    const code = trimmedString(edge.colo)?.toUpperCase()
    const colo = /^[A-Z]{3}$/.test(code) ? code : null
    // Tie each timing entry to the edge reported for that exact response.
    const headers = new Headers(connectionHeaders)
    if (colo) headers.set('Server-Timing', `edge;desc="${colo}"`)
    const visitor = lat === null || lon === null ? null : {
      lat,
      lon,
      city: trimmedString(edge.city),
      country: /^[A-Z]{2}$/.test(country) ? country : null,
    }

    return Response.json({
      visitor,
      colo,
      protocol: trimmedString(edge.httpProtocol),
      tls: trimmedString(edge.tlsVersion),
    }, { headers })
  },
}

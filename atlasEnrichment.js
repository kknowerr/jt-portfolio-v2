// Only public replies from a vetted Atlas measurement reach these services.
// The import screen has no server endpoint.
const networks = new Map()
const locations = new Map()
const day = 86400000

function remember(cache, key, value) {
  if (cache.size >= 512) cache.delete(cache.keys().next().value)
  cache.set(key, { value, expires: Date.now() + (value ? day : 3600000) })
}

function read(cache, key) {
  const hit = cache.get(key)
  return hit && hit.expires > Date.now() ? hit.value : undefined
}

async function lookup(url, signal) {
  const response = await fetch(url, {
    signal, redirect: 'manual', headers: { Accept: 'application/json', 'CF-Connecting-IP': '0.0.0.0' },
    cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 86400, '400-599': 0 } },
  })
  if (!response.ok) throw new Error('Lookup failed')
  return (await response.json()).data
}

async function locate(ips, signal) {
  const missing = ips.filter(ip => read(locations, ip) === undefined)
  if (!missing.length) return
  const result = await lookup('https://ipmap-api.ripe.net/v1/locate/all?client=trevinnovations&resources=' +
    missing.join(','), signal)
  for (const ip of missing) {
    const place = result?.[ip]
    const lat = place?.latitude
    const lon = place?.longitude
    const valid = place?.type === 'city' && Number.isFinite(lat) && Math.abs(lat) <= 90 &&
      Number.isFinite(lon) && Math.abs(lon) <= 180 && place.cityName && !place.contributions?.anycast
    remember(locations, ip, valid ? {
      city: place.cityName, country: place.countryCodeAlpha2, lat, lon,
    } : null)
  }
}

async function routing(ips, signal) {
  const jobs = ips.filter(ip => read(networks, ip) === undefined)
  async function next() {
    while (jobs.length && !signal.aborted) {
      const ip = jobs.shift()
      try {
        const result = await lookup('https://stat.ripe.net/data/prefix-overview/data.json?resource=' +
          encodeURIComponent(ip), signal)
        const as = result?.asns?.[0]
        remember(networks, ip, Number.isInteger(as?.asn) ? {
          asn: as.asn, provider: as.holder?.split(' - ').at(-1) || null,
        } : null)
      } catch { /* Keep measured replies even when the optional lookup fails. */ }
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, jobs.length) }, next))
}

// Reject physically implausible estimates. Passing this test is not confirmation.
function plausible(source, place, rtts) {
  if (!place || !source || !rtts.length) return false
  const rad = Math.PI / 180
  const a = Math.sin((place.lat - source.lat) * rad / 2) ** 2 +
    Math.cos(source.lat * rad) * Math.cos(place.lat * rad) *
    Math.sin((place.lon - source.lon) * rad / 2) ** 2
  const km = 12742 * Math.asin(Math.sqrt(Math.min(1, a)))
  return km <= 100 + 150 * Math.min(...rtts)
}

export async function enrichTrace(trace) {
  const ips = [...new Set(trace.hops.map(h => h.ip).filter(Boolean))].slice(0, 16)
  const finalIp = trace.reached && trace.hops.at(-1)?.ip
  const signal = AbortSignal.timeout(4300)
  // The anycast destination can be served from many cities. Never pin it from an IP.
  await Promise.allSettled([
    locate(ips.filter(ip => ip !== finalIp && ip !== '1.1.1.1'), signal),
    routing(ips, signal),
  ])
  const hops = trace.hops.map(h => {
    const place = read(locations, h.ip)
    const mapped = h.ip !== finalIp && plausible(trace.source, place, h.rtts)
    return { ...h, ...read(networks, h.ip), ...(mapped ? place : {}) }
  })
  return { ...trace, hops }
}

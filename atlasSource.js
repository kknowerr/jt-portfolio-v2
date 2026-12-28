const atlas = 'https://atlas.ripe.net/api/v2/'
const portfolioTarget = 'trevinnovations.com'
const referenceTarget = '1.1.1.1'
const referenceId = 178945997
// A geographically distributed panel of public participants in the DNS measurement.
// Send the same panel for everyone. Selection by proximity happens in the Worker.
const panel = [
  1013967, 61602, 50941, 1003040, 61113, 60323, 1009116, 1007645,
  1012986, 64237, 65507, 26201, 60892, 1008849, 1009243, 1009803,
  61573, 1004353, 1015131, 1015501, 21336, 22645, 28911, 35556,
  60032, 60797, 61860, 1008229, 1010025, 1010672, 54141, 60812,
]
const regions = { us: [37.77, -122.42], eu: [50.11, 8.68], ap: [35.68, 139.69], sa: [-23.55, -46.63] }
const cache = new Map()
const cacheTtl = 10 * 60_000
const staleTtl = 24 * 60 * 60_000
const probeLimit = 150

async function getJson(path, signal) {
  signal?.throwIfAborted()
  const cached = cache.get(path)
  if (cached && Date.now() - cached.at < cacheTtl) return cached.data

  const timeout = AbortSignal.timeout(path.includes('/latest/') ? 7000 : 3500)
  try {
    const response = await fetch(`${atlas}${path}`, {
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      credentials: 'omit',
      redirect: 'manual',
      // Cloudflare can forward a visitor address to non-Cloudflare origins by default.
      headers: { 'CF-Connecting-IP': '0.0.0.0' },
    })
    if (!response.ok) throw new Error('RIPE Atlas returned an error.')
    const data = await response.json()
    cache.delete(path)
    cache.set(path, { data, at: Date.now() })
    if (cache.size > 24) cache.delete(cache.keys().next().value)
    return data
  } catch {
    signal?.throwIfAborted()
    return cached && Date.now() - cached.at < staleTtl ? cached.data : null
  }
}

function validId(value) {
  return Number.isSafeInteger(value) && value > 0
}

function canonicalIp(value) {
  if (typeof value !== 'string') return null
  if (/^(?:0|[1-9]\d{0,2})(?:\.(?:0|[1-9]\d{0,2})){3}$/.test(value)) {
    return value.split('.').every(part => Number(part) < 256) ? value : null
  }
  if (!/^[a-f\d.:]+$/i.test(value) || !value.includes(':')) return null
  try {
    return new URL(`http://[${value}]/`).hostname.slice(1, -1)
  } catch {
    return null
  }
}

function isPublicIp(ip) {
  if (!ip) return false
  if (ip.includes(':')) {
    // The IPv6 global unicast range, excluding special-use and documentation blocks.
    const [first, second = '0'] = ip.split(':')
    return /^[23][\da-f]{3}$/.test(first)
      && !(first === '2001' && (second === 'db8' || parseInt(second || '0', 16) < 512))
      && first !== '2002'
      && !(first === '3fff' && parseInt(second || '0', 16) < 4096)
  }

  const [a, b, c] = ip.split('.').map(Number)
  return a > 0 && a < 224 && a !== 10 && a !== 127
    && !(a === 100 && b >= 64 && b < 128)
    && !(a === 169 && b === 254)
    && !(a === 172 && b >= 16 && b < 32)
    && !(a === 192 && (b === 168 || (b === 0 && (c === 0 || c === 2)) || (b === 88 && c === 99)))
    && !(a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100)))
    && !(a === 203 && b === 0 && c === 113)
}

function readHops(rows, origins) {
  const hops = []
  const seen = new Set()
  for (const row of rows.slice(0, 64)) {
    if (!validId(row?.hop) || row.hop > 64 || seen.has(row.hop)) continue
    seen.add(row.hop)
    const rtts = []
    const responders = new Set()
    let privateReply = false
    for (const reply of Array.isArray(row.result) ? row.result.slice(0, 16) : []) {
      if (Number.isFinite(reply?.rtt) && reply.rtt >= 0) rtts.push(reply.rtt)
      const ip = canonicalIp(reply?.from)
      if (ip && isPublicIp(ip) && !origins.has(ip)) responders.add(ip)
      else if (ip) privateReply = true
    }
    const ips = [...responders]
    hops.push({
      hop: row.hop,
      ip: ips[0] ?? null,
      rtts,
      ...(ips.length > 1 && { responders: ips }),
      ...(privateReply && !ips.length && { private: true }),
    })
  }
  return hops.sort((a, b) => a.hop - b.hop)
}

function targetName(value) {
  return typeof value === 'string' ? value.toLowerCase().replace(/\.$/, '') : null
}

function isMeasurement(row, target) {
  return validId(row?.id) && row.is_public === true && row.type === 'traceroute'
    && targetName(row.target) === target
    && (target !== referenceTarget || row.target_ip === referenceTarget)
}

function readTrace(row, measurement, target, now) {
  const destination = canonicalIp(row?.dst_addr)
  if (!isPublicIp(destination) || targetName(row.dst_name) !== target
    || (target === referenceTarget && destination !== referenceTarget)
    || row.type !== 'traceroute' || row.msm_id !== measurement.id || !validId(row.prb_id)
    || !validId(row.timestamp) || row.timestamp > now + 60 || !Array.isArray(row.result)) return null

  const protocol = typeof row.proto === 'string' ? row.proto.toUpperCase() : ''
  if (!['ICMP', 'UDP', 'TCP'].includes(protocol)) return null

  const hops = readHops(row.result, new Set([canonicalIp(row.src_addr), canonicalIp(row.from)]))
  if (!hops.some(hop => hop.ip)) return null
  return {
    measurementId: measurement.id,
    probeId: row.prb_id,
    timestamp: row.timestamp,
    target,
    reference: target === referenceTarget,
    reached: hops.some(hop => hop.ip === destination || hop.responders?.includes(destination)),
    protocol,
    hops,
  }
}

function validCoordinates(lat, lon) {
  return Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lon) && Math.abs(lon) <= 180
}

function distance([lat, lon], source) {
  const radians = Math.PI / 180
  // The haversine's inner term preserves distance order without computing the arc.
  return Math.sin((lat - source.lat) * radians / 2) ** 2
    + Math.cos(lat * radians) * Math.cos(source.lat * radians)
      * Math.sin((lon - source.lon) * radians / 2) ** 2
}

function compareCandidates(a, b) {
  return b.quality - a.quality || a.proximity - b.proximity || b.trace.timestamp - a.trace.timestamp
}

function latestResults(id, signal, ids) {
  const subset = ids ? '&probe_ids=' + ids.join(',') : ''
  return getJson(`measurements/${id}/latest/?format=json&public_only=true${subset}`, signal)
}

async function measurementTrace(measurement, target, data, point, signal) {
  const rows = Array.isArray(data) ? data : Object.values(data ?? {}).flat()
  const now = Math.floor(Date.now() / 1000)
  const traces = new Map()
  for (const row of rows) {
    const trace = readTrace(row, measurement, target, now)
    if (trace && trace.timestamp > (traces.get(trace.probeId)?.timestamp ?? 0)) traces.set(trace.probeId, trace)
  }
  const ids = [...traces.values()].sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, probeLimit).map(trace => trace.probeId).sort((a, b) => a - b)
  if (!ids.length) return null

  const probes = await getJson(`probes/?id__in=${ids.join(',')}&fields=id,country_code,status,geometry,asn_v4&format=json&page_size=${probeLimit}`, signal)
  if (!Array.isArray(probes?.results)) return null

  const freshness = Math.min(3 * 86400, Math.max(7200, (measurement.interval || 0) * 3))
  const candidates = []
  for (const probe of probes.results) {
    const trace = traces.get(probe?.id)
    if (!trace || !Array.isArray(probe.geometry?.coordinates)) continue
    const [lon, lat] = probe.geometry.coordinates
    if (!validCoordinates(lat, lon) || typeof probe.country_code !== 'string' || !/^[A-Z]{2}$/.test(probe.country_code)) continue
    const asn = validId(probe.asn_v4) && probe.asn_v4 <= 4294967295 ? probe.asn_v4 : null
    const source = { lat, lon, country: probe.country_code, asn }
    const quality = 8 * Number(now - trace.timestamp <= freshness)
      + 4 * Number(probe.status?.id === 1)
      + 2 * Number(trace.reached)
      + Number(trace.hops.filter(hop => hop.ip).length >= 3)
    candidates.push({ quality, proximity: point ? distance(point, source) : 0, trace: { ...trace, source } })
  }
  candidates.sort(compareCandidates)
  return candidates[0] ?? null
}

export async function getAtlasTrace({ lat, lon, region = 'auto', signal } = {}) {
  const point = Object.hasOwn(regions, region) ? regions[region] : validCoordinates(lat, lon) ? [lat, lon] : null
  const discovery = await getJson(`measurements/?target=${portfolioTarget}&type=traceroute&is_public=true&page_size=5&ordering=-id`, signal)
  if (Array.isArray(discovery?.results)) {
    const portfolio = discovery.results.slice(0, 5).filter(row => isMeasurement(row, portfolioTarget))
    const matches = await Promise.all(portfolio.map(async row =>
      measurementTrace(row, portfolioTarget, await latestResults(row.id, signal), point, signal)))
    const best = matches.filter(Boolean).sort(compareCandidates)[0]
    if (best) return best.trace
  }

  const [reference, data] = await Promise.all([
    getJson(`measurements/${referenceId}/?format=json`, signal),
    latestResults(referenceId, signal, panel),
  ])
  if (reference?.id !== referenceId || !isMeasurement(reference, referenceTarget)) return null
  let result = await measurementTrace(reference, referenceTarget, data, point, signal)
  if (!result && (!data || data.length === 0)) {
    const full = await latestResults(referenceId, signal)
    result = await measurementTrace(reference, referenceTarget, full, point, signal)
  }
  return result?.trace ?? null
}

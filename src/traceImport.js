const maxBytes = 128 * 1024
const maxHop = 64
const hopLimit = 'Traceroutes are limited to 64 hops.'
const badHop = 'A traceroute hop is malformed.'
const noHops = 'No traceroute hops were found.'

function isIp(value) {
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(value)) {
    return value.split('.').every(part => Number(part) <= 255)
  }
  if (!/^[\da-f:.]+(?:%[\w.-]+)?$/i.test(value) || !value.includes(':')) return false
  try {
    new URL(`http://[${value.split('%')[0]}]/`)
    return true
  } catch {
    return false
  }
}

function isHostname(value) {
  return value.length <= 254 && /[a-z]/i.test(value)
    && /^(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)*[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.?$/i.test(value)
}

function unwrapAddress(value) {
  return value?.match(/^\(([^()]+)\)$|^\[([^\]]+)\]$/)?.slice(1).find(Boolean)
}

function hopNumber(hop) {
  if (!Number.isInteger(hop) || hop < 1) throw new Error(badHop)
  if (hop > maxHop) throw new Error(hopLimit)
  return hop
}

function replyHop(hop, replies, rtts, lessThan) {
  const { ip = null, hostname = null } = replies[0] ?? {}
  const responders = [...new Set(replies.map(reply => reply.ip ?? reply.hostname))]
  return {
    hop: hopNumber(hop), ip, hostname, rtts,
    ...(lessThan && { lessThan: true }),
    ...(responders.length > 1 && { responders }),
  }
}

function readTextHop(hop, body) {
  const rtts = []
  const under = []
  const hasTimeout = body.includes('*') || /request timed out\.?$/i.test(body)
  const addresses = body
    .replace(/(<\s*)?(\d+(?:\.\d+)?|\.\d+)\s*ms\b/gi, (_, less, value) => {
      const time = Number(value)
      if (!Number.isFinite(time)) throw new Error(badHop)
      rtts.push(time)
      under.push(Boolean(less))
      return ' '
    })
    .replace(/request timed out\.?$/i, '')
    .replace(/\*|![\w-]+|!<\d+>/g, ' ')
    .trim()
  if (!rtts.length && !hasTimeout) throw new Error(badHop)

  const replies = []
  const parts = addresses.match(/\S+/g) ?? []
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]
    const address = unwrapAddress(part) ?? part
    if (isIp(address)) {
      replies.push({ ip: address })
      continue
    }
    if (!isHostname(part)) throw new Error(badHop)
    const candidate = unwrapAddress(parts[i + 1])
    if (candidate && isIp(candidate)) {
      replies.push({ ip: candidate, hostname: part })
      i++
    } else {
      replies.push({ hostname: part })
    }
  }
  if (rtts.length && !replies.length) throw new Error(badHop)
  const row = replyHop(hop, replies, rtts, under.some(Boolean))
  if (row.lessThan) row.under = under
  return row
}

function readText(text) {
  let target = null
  const hops = []
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    const header = line.match(/^(?:traceroute(?:6)? to|tracing route to)\s+([^\s,(]+)/i)
    if (header) {
      if (target || hops.length) throw new Error('Paste one traceroute at a time.')
      target = unwrapAddress(header[1]) ?? header[1]
      continue
    }
    const row = line.match(/^(\d+)\s+(.+)$/)
    if (!row) continue
    if (hops.length === maxHop) throw new Error(hopLimit)
    hops.push(readTextHop(Number(row[1]), row[2]))
  }
  return { target, timestamp: null, hops }
}

function readAtlasHop(row) {
  if (!row || !Array.isArray(row.result)) throw new Error(badHop)
  const replies = []
  const rtts = []
  for (const reply of row.result) {
    if (!reply || typeof reply !== 'object') throw new Error(badHop)
    if (reply.from !== undefined) {
      if (typeof reply.from !== 'string' || !isIp(reply.from)) throw new Error(badHop)
      replies.push({ ip: reply.from })
    }
    if (reply.rtt !== undefined) {
      if (!Number.isFinite(reply.rtt) || reply.rtt < 0) throw new Error(badHop)
      rtts.push(reply.rtt)
    }
  }
  return replyHop(row.hop, replies, rtts)
}

function readNormalizedHop(row) {
  if (!row || !Array.isArray(row.rtts) || !row.rtts.every(rtt => Number.isFinite(rtt) && rtt >= 0)) {
    throw new Error(badHop)
  }
  const { ip = null, hostname = null, rtts, lessThan, responders, lat, lon, city, asn, provider } = row
  if (ip !== null && (typeof ip !== 'string' || !isIp(ip))) throw new Error(badHop)
  if (hostname !== null && (typeof hostname !== 'string' || !isHostname(hostname))) throw new Error(badHop)
  if (responders !== undefined && (!Array.isArray(responders) || !responders.every(value =>
    typeof value === 'string' && (isIp(value) || isHostname(value))))) throw new Error(badHop)

  return {
    hop: hopNumber(row.hop), ip, hostname, rtts,
    ...(lessThan === true && { lessThan }),
    ...(responders && { responders: [...new Set(responders)] }),
    ...(Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lon) && Math.abs(lon) <= 180 && { lat, lon }),
    ...(typeof city === 'string' && city.trim() && { city: city.trim() }),
    ...(Number.isInteger(asn) && asn > 0 && asn <= 4294967295 && { asn }),
    ...(typeof provider === 'string' && provider.trim() && { provider: provider.trim() }),
  }
}

function readJson(text) {
  let trace
  try {
    trace = JSON.parse(text)
  } catch {
    throw new Error('The traceroute JSON is invalid.')
  }
  if (Array.isArray(trace)) {
    if (trace.length !== 1) throw new Error('Paste one traceroute at a time.')
    trace = trace[0]
  }
  if (!trace || typeof trace !== 'object') throw new Error(noHops)
  const atlas = Array.isArray(trace.result) && (trace.type === undefined || trace.type === 'traceroute')
  const rows = atlas ? trace.result : trace.hops
  if (!Array.isArray(rows)) throw new Error(noHops)
  if (rows.length > maxHop) throw new Error(hopLimit)

  const name = atlas ? trace.dst_name || trace.dst_addr : trace.target
  return {
    target: typeof name === 'string' && name.trim() ? name.trim() : null,
    timestamp: Number.isSafeInteger(trace.timestamp) && trace.timestamp >= 0 && trace.timestamp <= 8640000000000 ? trace.timestamp : null,
    hops: rows.map(atlas ? readAtlasHop : readNormalizedHop),
  }
}

export function parseTrace(input) {
  if (typeof input !== 'string') throw new Error(noHops)
  if (input.length > maxBytes || new TextEncoder().encode(input).length > maxBytes) {
    throw new Error('Traceroute text is limited to 128 KiB.')
  }

  const text = input.trim()
  const trace = /^[{[]/.test(text) ? readJson(text) : readText(text)
  if (!trace.hops.length) throw new Error(noHops)
  const numbers = new Set(trace.hops.map(row => row.hop))
  if (numbers.size !== trace.hops.length) throw new Error('A traceroute hop number appears more than once.')
  trace.hops.sort((a, b) => a.hop - b.hop)
  return trace
}

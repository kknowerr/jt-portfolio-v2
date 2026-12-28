import assert from 'node:assert/strict'
import test from 'node:test'

const referenceId = 178945997
const reference = { id: referenceId, target: '1.1.1.1', target_ip: '1.1.1.1', is_public: true, type: 'traceroute', interval: 1800 }
const portfolio = { id: 90342, target: 'trevinnovations.com', target_ip: '104.16.0.1', is_public: true, type: 'traceroute' }

function result(id, overrides = {}) {
  return {
    prb_id: id,
    msm_id: referenceId,
    timestamp: Math.floor(Date.now() / 1000) - 120,
    dst_name: '1.1.1.1',
    dst_addr: '1.1.1.1',
    src_addr: '10.0.0.2',
    from: '8.8.8.8',
    type: 'traceroute',
    proto: 'UDP',
    result: [
      { hop: 1, result: [{ from: '10.0.0.7', rtt: 0.2 }, { from: '100.66.0.1', rtt: 0.8 }] },
      { hop: 2, result: [{ from: '8.8.8.8', rtt: 1 }, { from: '192.0.2.1', rtt: 1.2 }] },
      { hop: 3, result: [{ x: '*' }] },
      { hop: 4, result: [{ from: '4.2.2.1', rtt: 6 }, { from: '9.9.9.9', rtt: 7 }, { from: '172.16.0.1', rtt: 8 }] },
      { hop: 5, result: [{ from: '2606:4700:0:0::1', rtt: 9 }, { from: '3fff::1', rtt: 10 }, { from: 'fe80::1', rtt: 10 }] },
      { hop: 6, result: [{ from: '1.1.1.1', rtt: 12 }] },
    ],
    ...overrides,
  }
}

function probe(id, lat, lon, country_code, connected = true) {
  return { id, geometry: { coordinates: [lon, lat] }, country_code, asn_v4: 6453, status: { id: connected ? 1 : 2 } }
}

async function mockAtlas(t, fixtures) {
  const urls = []
  t.mock.method(globalThis, 'fetch', async (address, options) => {
    const url = new URL(address)
    urls.push(url)
    assert.equal(url.origin, 'https://atlas.ripe.net')
    assert.equal(options.method ?? 'GET', 'GET')
    assert.equal(options.credentials, 'omit')
    assert.equal(options.redirect, 'manual')
    assert.deepEqual(options.headers, { 'CF-Connecting-IP': '0.0.0.0' })
    assert.ok(options.signal)
    if (fixtures.unavailable) return new Response(null, { status: 503 })
    switch (url.pathname) {
      case '/api/v2/measurements/':
        assert.equal(url.searchParams.get('target'), 'trevinnovations.com')
        assert.equal(url.searchParams.get('is_public'), 'true')
        return Response.json({ results: fixtures.discovery ?? [] })
      case `/api/v2/measurements/${referenceId}/`:
        return Response.json(fixtures.reference ?? reference)
      case `/api/v2/measurements/${referenceId}/latest/`:
      case `/api/v2/measurements/${portfolio.id}/latest/`:
        assert.equal(url.searchParams.get('public_only'), 'true')
        return Response.json(fixtures.latest)
      case '/api/v2/probes/':
        return Response.json({ results: fixtures.probes })
      default:
        assert.fail(`Unexpected RIPE Atlas path: ${url.pathname}`)
    }
  })

  const module = await import(`../atlasSource.js?test=${encodeURIComponent(t.name)}`)
  return { getAtlasTrace: module.getAtlasTrace, urls }
}

test('selects a nearby fresh connected probe, excluding private and probe-origin addresses', async t => {
  const { getAtlasTrace, urls } = await mockAtlas(t, {
    latest: [
      result(1), result(2), result(3),
      result(4, { timestamp: Math.floor(Date.now() / 1000) - 20_000 }),
      result(5, { result: result(5).result.slice(0, -1) }),
    ],
    probes: [
      probe(1, 51.5, -0.12, 'GB'), probe(2, 35.68, 139.69, 'JP'),
      probe(3, 40.7128, -74.0060, 'US', false), probe(4, 40.7128, -74.0060, 'US'),
      probe(5, 40.7128, -74.0060, 'US'),
    ],
  })
  const uk = await getAtlasTrace({ lat: 40.7128, lon: -74.0060 })
  assert.equal(uk.probeId, 1)
  assert.equal(uk.reached, true)
  assert.equal(uk.target, '1.1.1.1')
  assert.equal(uk.reference, true)
  assert.deepEqual(uk.source, { lat: 51.5, lon: -0.12, country: 'GB', asn: 6453 })
  assert.deepEqual(uk.hops, [
    { hop: 1, ip: null, rtts: [0.2, 0.8], private: true },
    { hop: 2, ip: null, rtts: [1, 1.2], private: true },
    { hop: 3, ip: null, rtts: [] },
    { hop: 4, ip: '4.2.2.1', rtts: [6, 7, 8], responders: ['4.2.2.1', '9.9.9.9'] },
    { hop: 5, ip: '2606:4700::1', rtts: [9, 10, 10] },
    { hop: 6, ip: '1.1.1.1', rtts: [12] },
  ])
  assert.equal((await getAtlasTrace({ region: 'ap', lat: 40.7128, lon: -74.0060 })).probeId, 2)
  assert.equal(urls.length, 4)
  assert.ok(urls.every(url => !/40\.7128|74\.006|region=/.test(url.href)))
  assert.equal(urls.at(-1).searchParams.get('id__in'), '1,2,3,4,5')
})

test('uses a public portfolio result before the reference and reads keyed result sets', async t => {
  const route = result(1, { msm_id: portfolio.id, dst_name: 'TREVINNOVATIONS.COM.', dst_addr: '104.16.0.1' })
  route.result[5] = { hop: 6, result: [{ from: '104.16.0.1', rtt: 12 }] }
  const { getAtlasTrace, urls } = await mockAtlas(t, {
    discovery: [{ ...portfolio, id: 9, is_public: false }, { ...portfolio, id: 10, type: 'ping' }, portfolio],
    latest: { 1: [route] },
    probes: [probe(1, 50.11, 8.68, 'DE')],
  })
  const trace = await getAtlasTrace({ region: 'eu' })
  assert.equal(trace.reference, false)
  assert.equal(trace.reached, true)
  assert.equal(trace.target, 'trevinnovations.com')
  assert.equal(trace.measurementId, portfolio.id)
  assert.equal(urls.length, 3)
})

test('rejects Atlas rows with a mismatched target, ID or type', async t => {
  const { getAtlasTrace, urls } = await mockAtlas(t, {
    latest: [result(1, { dst_addr: '1.0.0.1' }), result(2, { type: 'ping' }), result(3, { msm_id: 5 })],
  })
  assert.equal(await getAtlasTrace(), null)
  assert.equal(urls.length, 3)
})

test('rejects a private reference definition before retrieving probes', async t => {
  const { getAtlasTrace, urls } = await mockAtlas(t, { reference: { ...reference, is_public: false }, latest: [result(1)] })
  assert.equal(await getAtlasTrace(), null)
  assert.equal(urls.length, 3)
})

test('returns an incomplete old trace with the original observation time and falls back to cached inputs', async t => {
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const timestamp = Math.floor(now / 1000) - 20_000
  const fixtures = {
    latest: [result(1, { timestamp, result: result(1).result.slice(0, -1) })],
    probes: [probe(1, -23.55, -46.63, 'BR')],
  }
  const { getAtlasTrace, urls } = await mockAtlas(t, fixtures)
  const first = await getAtlasTrace({ region: 'sa' })
  assert.equal(first.reached, false)
  assert.equal(first.timestamp, timestamp)
  now += 11 * 60_000
  fixtures.unavailable = true
  assert.deepEqual(await getAtlasTrace({ region: 'sa' }), first)
  assert.equal(urls.length, 8)
  now += 24 * 60 * 60_000
  assert.equal(await getAtlasTrace({ region: 'sa' }), null)
})

test('honors a cancelled request without fetching', async t => {
  const { getAtlasTrace, urls } = await mockAtlas(t, {})
  await assert.rejects(getAtlasTrace({ signal: AbortSignal.abort() }), { name: 'AbortError' })
  assert.equal(urls.length, 0)
})

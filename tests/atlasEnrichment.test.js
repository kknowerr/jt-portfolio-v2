import assert from 'node:assert/strict'
import test from 'node:test'
import { enrichTrace } from '../atlasEnrichment.js'

test('uses a single location batch and omits the anycast target and implausible estimates', async t => {
  const urls = []
  const input = {
    source: { lat: 34, lon: -118 }, reached: true,
    hops: [
      { hop: 1, ip: null, private: true, rtts: [1] },
      { hop: 2, ip: '8.8.4.4', rtts: [2] },
      { hop: 3, ip: '8.8.8.8', rtts: [5] },
      { hop: 4, ip: '1.1.1.1', rtts: [15] },
    ],
  }
  t.mock.method(globalThis, 'fetch', async (address, options) => {
    const url = new URL(address)
    urls.push(url)
    assert.equal(options.redirect, 'manual')
    assert.equal(options.headers['CF-Connecting-IP'], '0.0.0.0')
    if (url.hostname === 'ipmap-api.ripe.net') {
      return Response.json({ data: {
        '8.8.4.4': { cityName: 'Los Angeles', type: 'city', latitude: 34, longitude: -118 },
        '8.8.8.8': { cityName: 'Tokyo', type: 'city', latitude: 35.7, longitude: 139.6 },
      } })
    }
    assert.equal(url.hostname, 'stat.ripe.net')
    return Response.json({ data: { asns: [{ asn: 64500, holder: 'EXAMPLE - Example network' }] } })
  })
  const a = await enrichTrace(input)
  assert.equal(a.hops[1].city, 'Los Angeles')
  assert.equal(a.hops[2].city, undefined)
  assert.equal(a.hops[3].city, undefined)
  assert.equal(a.hops[3].provider, 'Example network')
  assert.equal(a.hops[0].asn, undefined)
  const batch = urls.filter(url => url.hostname === 'ipmap-api.ripe.net')
  assert.equal(batch.length, 1)
  assert.equal(batch[0].searchParams.get('resources'), '8.8.4.4,8.8.8.8')
  assert.deepEqual(await enrichTrace(input), a)
  assert.equal(urls.length, 4)
})

test('optional location and route registry failures leave the original hop intact', async t => {
  t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 503 }))
  const sample = { source: { lat: 34, lon: -118 }, hops: [{ hop: 1, ip: '9.9.9.9', rtts: [3] }] }
  assert.deepEqual(await enrichTrace(sample), sample)
})

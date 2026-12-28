import assert from 'node:assert/strict'
import test from 'node:test'
import { parseTrace } from '../src/traceImport.js'

test('parses macOS and Linux hops without inventing missing rows', () => {
  const trace = parseTrace(`
traceroute to example.net (203.0.113.9), 64 hops max, 52 byte packets
 1  gateway (192.168.1.1)  0.738 ms  0.812 ms  0.904 ms
 2  * * *
 4  198.51.100.1  4.866 ms !H  198.51.100.2  5.62 ms  4.26 ms
 5  203.0.113.9 (203.0.113.9)  5.61 ms  *  6.42 ms
`)
  assert.deepEqual(trace, {
    target: 'example.net',
    timestamp: null,
    hops: [
      { hop: 1, ip: '192.168.1.1', hostname: 'gateway', rtts: [0.738, 0.812, 0.904] },
      { hop: 2, ip: null, hostname: null, rtts: [] },
      { hop: 4, ip: '198.51.100.1', hostname: null, rtts: [4.866, 5.62, 4.26], responders: ['198.51.100.1', '198.51.100.2'] },
      { hop: 5, ip: '203.0.113.9', hostname: null, rtts: [5.61, 6.42] },
    ],
  })
})

test('parses Windows tracert for IPv6 with less-than timings and timeouts', () => {
  const input = [
    'Tracing route to example.net [2001:db8::18]',
    'over a maximum of 30 hops:',
    '  1    <1 ms    <1 ms     2 ms  router.local [fe80::1%14]',
    '  2     *        *        *     Request timed out.',
    '  3    14 ms    15 ms    14 ms  2001:db8::18',
    'Trace complete.',
  ].join('\r\n')
  assert.deepEqual(parseTrace(input), {
    target: 'example.net',
    timestamp: null,
    hops: [
      { hop: 1, ip: 'fe80::1%14', hostname: 'router.local', rtts: [1, 1, 2], lessThan: true, under: [true, true, false] },
      { hop: 2, ip: null, hostname: null, rtts: [] },
      { hop: 3, ip: '2001:db8::18', hostname: null, rtts: [14, 15, 14] },
    ],
  })
})

test('accepts headerless text with IPv6 or hostname-only responders', () => {
  assert.deepEqual(parseTrace('2  ::ffff:192.0.2.1  3ms\n3  router.local  4 ms'), {
    target: null,
    timestamp: null,
    hops: [
      { hop: 2, ip: '::ffff:192.0.2.1', hostname: null, rtts: [3] },
      { hop: 3, ip: null, hostname: 'router.local', rtts: [4] },
    ],
  })
})

test('parses one RIPE Atlas traceroute result with raw RTTs and responders', () => {
  const result = {
    type: 'traceroute',
    dst_name: '2001:db8::1',
    dst_addr: '2001:db8::1',
    timestamp: 1735689600,
    result: [
      { hop: 1, result: [{ from: '2001:db8::a', rtt: 1.252 }, { x: '*' }, { from: '2001:db8::b', rtt: 2.652 }] },
      { hop: 2, result: [{ x: '*' }] },
    ],
  }
  const expected = {
    target: '2001:db8::1',
    timestamp: 1735689600,
    hops: [
      { hop: 1, ip: '2001:db8::a', hostname: null, rtts: [1.252, 2.652], responders: ['2001:db8::a', '2001:db8::b'] },
      { hop: 2, ip: null, hostname: null, rtts: [] },
    ],
  }
  assert.deepEqual(parseTrace(JSON.stringify(result)), expected)
  assert.deepEqual(parseTrace(JSON.stringify([result])), expected)
})

test('reads explicitly supplied location and network metadata from normalized JSON', () => {
  const input = {
    target: 'example.net',
    hops: [
      { hop: 1, ip: '192.0.2.1', rtts: [1], lat: 45.52, lon: -122.68, city: ' Portland ', asn: 64496, provider: ' Example ISP ' },
      { hop: 2, ip: '192.0.2.2', rtts: [2], lat: 120, lon: -200 },
    ],
  }
  assert.deepEqual(parseTrace(JSON.stringify(input)), {
    target: 'example.net',
    timestamp: null,
    hops: [
      { hop: 1, ip: '192.0.2.1', hostname: null, rtts: [1], lat: 45.52, lon: -122.68, city: 'Portland', asn: 64496, provider: 'Example ISP' },
      { hop: 2, ip: '192.0.2.2', hostname: null, rtts: [2] },
    ],
  })
})

test('rejects malformed input, ambiguous pastes and inputs outside the limits', () => {
  for (const input of ['', 'Some prose about routers', '1 introduction', '1 router.invalid -1 ms', '1 999.1.1.1 1 ms', '{}', '{"hops": [null]}']) {
    assert.throws(() => parseTrace(input), /traceroute hop/i, input)
  }
  assert.throws(() => parseTrace('{"type":}'), /JSON is invalid/)
  assert.throws(() => parseTrace('[{}, {}]'), /one traceroute/)
  assert.throws(() => parseTrace('1 * * *\n1 * * *'), /more than once/)
  assert.throws(() => parseTrace('65 * * *'), /64 hops/)
  assert.throws(() => parseTrace('é'.repeat(65537)), /128 KiB/)
  assert.equal(parseTrace('64 * * *').hops[0].hop, 64)
})

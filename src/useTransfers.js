import { useEffect, useState } from 'react'

function resourceLabel(entry, path) {
  if (entry.entryType === 'navigation') return 'Document'
  if (path === '/api/atlas') return 'Atlas route'
  if (path === '/api/connection') return 'Connection'
  if (path.includes('/outlines')) return 'Map detail'
  if (path.endsWith('.woff2')) return 'Font'
  if (path.endsWith('.css')) return 'Stylesheet'
  if (/\.[cm]?js$/.test(path)) return 'Script'
  if (path.includes('/favicon')) return 'Site icon'
  if (path.includes('/tiv-logo')) return 'Logo'
  if (entry.initiatorType === 'img') return 'Image'
  return 'Resource'
}

// Keep coarse labels, never a request URL, query, header or response body.
function summarize(entry) {
  const url = new URL(entry.name)
  if (url.origin !== location.origin || !/^https?:$/.test(url.protocol)) return null
  const { requestStart, responseStart, responseEnd, transferSize, decodedBodySize } = entry
  const cached = entry.deliveryType === 'cache' || (transferSize === 0 && decodedBodySize > 0)
  // A cancelled fetch can have an end time without ever receiving a response.
  if (!responseEnd || (!cached && (!responseStart || responseEnd < responseStart))) return null
  const code = url.pathname === '/api/connection'
    ? entry.serverTiming?.find(metric => metric.name === 'edge')?.description
    : null
  const measured = !cached && requestStart > 0 && responseStart >= requestStart
  return {
    label: resourceLabel(entry, url.pathname),
    colo: /^[A-Z]{3}$/.test(code) ? code : null,
    start: requestStart || entry.startTime,
    end: responseEnd,
    cached,
    status: entry.responseStatus || null,
    bytes: entry.encodedBodySize,
    wait: measured ? responseStart - requestStart : null,
    download: measured ? responseEnd - responseStart : null,
  }
}

function append(previous, entries) {
  const rows = entries.map(summarize).filter(Boolean)
  if (!rows.length) return previous
  // Repeated connection checks shouldn't push the page load out of view.
  let checks = 0
  let files = 0
  return [...rows, ...previous].sort((a, b) => b.end - a.end)
    .filter(row => row.label === 'Connection' ? ++checks <= 24 : ++files <= 24)
}

export default function useTransfers() {
  const [rows, setRows] = useState(() => append([], performance.getEntriesByType('navigation')))
  useEffect(() => {
    if (!window.PerformanceObserver?.supportedEntryTypes?.includes('resource')) return
    const observer = new PerformanceObserver(list => {
      const entries = list.getEntries()
      setRows(previous => append(previous, entries))
    })
    observer.observe({ type: 'resource', buffered: true })
    return () => observer.disconnect()
  }, [])
  return rows
}

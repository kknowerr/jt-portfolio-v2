import { useState } from 'react'

function ms(value) {
  if (value === null) return '—'
  if (value === 0) return '0 ms'
  if (value < 0.1) return '<0.1 ms'
  return (value < 10 ? value.toFixed(1) : Math.round(value)) + ' ms'
}

function size(bytes) {
  if (!Number.isFinite(bytes)) return '—'
  if (bytes < 1024) return bytes + ' B'
  return (bytes / 1024).toFixed(1) + ' KiB'
}

function startTime(start) {
  return new Date(performance.timeOrigin + start).toTimeString().slice(0, 8)
}

export default function Transfers({ rows }) {
  const [filesOnly, setFilesOnly] = useState(false)
  const visible = filesOnly ? rows.filter(row => row.label !== 'Connection' && row.label !== 'Atlas route') : rows
  const longest = Math.max(0.1, ...visible.map(row => row.wait + row.download))
  const supported = window.PerformanceObserver?.supportedEntryTypes?.includes('resource')

  return (
    <section className="transactions" aria-label="Site requests">
      <div className="traffic-title">
        <h2>Host → browser</h2>
        <button type="button" aria-pressed={filesOnly} onClick={() => setFilesOnly(value => !value)}>
          Files only
        </button>
      </div>
      {!supported && <p>This browser can only show the document timing.</p>}
      {visible.length ? (
        <div className="traffic-scroll" tabIndex={0} role="region" aria-label="Recent responses, newest first">
          <table>
            <thead>
              <tr>
                <th className="started" scope="col">Local time</th>
                <th scope="col">Request</th>
                <th className="http" scope="col">HTTP</th>
                <th className="waterfall" scope="col">Request to response end</th>
                <th className="wait" scope="col">First byte</th>
                <th className="receive" scope="col">Download</th>
                <th className="bytes" scope="col" title="Encoded response body size">Body</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row, index) => (
                <tr key={row.start + '-' + index} className="transfer">
                  <td className="started">{startTime(row.start)}</td>
                  <th scope="row">
                    {row.label}
                    {row.colo && <span className="transfer-colo"> {row.colo}</span>}
                  </th>
                  <td className="http">{row.status || '—'}</td>
                  <td className="waterfall" aria-hidden="true">
                    {row.wait !== null && <div>
                      <i style={{ width: 100 * row.wait / longest + '%' }} />
                      <i style={{ width: 100 * row.download / longest + '%' }} />
                    </div>}
                  </td>
                  {row.cached ? <td colSpan="2" className="cached">Cached</td> : <>
                    <td>{ms(row.wait)}</td>
                    <td>{ms(row.download)}</td>
                  </>}
                  <td className="bytes">{size(row.bytes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : <p>No responses recorded yet.</p>}
    </section>
  )
}

import { useEffect, useRef, useState } from 'react'
import { Activity, RefreshCw, X } from 'lucide-react'
import Globe from './Globe'
import Transfers from './Transfers'
import useTransfers from './useTransfers'
import RouteExplorer from './RouteExplorer'
import './network.css'

const messages = {
  offline: 'Offline',
  checking: 'Locating connection…',
  unavailable: 'Connection data unavailable',
}

function coordinates({ lat, lon }) {
  return `${Math.abs(lat).toFixed(1)}° ${lat < 0 ? 'S' : 'N'}  ${Math.abs(lon).toFixed(1)}° ${lon < 0 ? 'W' : 'E'}`
}

function locationName(visitor) {
  if (!visitor) return 'Unknown location'
  return [visitor.city, visitor.country].filter(Boolean).join(', ') || coordinates(visitor)
}

function Summary({ connection, onExpand }) {
  const { visitor, edge, colo, ms, status, refresh } = connection
  if (status !== 'connected') {
    return (
      <div className="map-summary" role="status">
        {messages[status]}
        {status === 'unavailable' && <button onClick={refresh}><RefreshCw size={14} /> Retry</button>}
      </div>
    )
  }
  return (
    <button className="map-summary" onClick={onExpand} title="Inspect connection and site traffic">
      <span className="client-place">{locationName(visitor)}</span>
      <span className="edge-place">
        {edge && <span className="edge-city">{edge.city}</span>}
        {colo || 'Unknown edge'}
      </span>
      <span className="map-time"><Activity size={16} />{ms} ms</span>
    </button>
  )
}

function ResponseHistory({ connection }) {
  const { samples, ms, refresh } = connection
  const peak = Math.max(...samples, 1)
  const minimum = Math.min(...samples)
  return (
    <div className="response-history">
      <div className="map-heading">
        <span>{connection.pending ? 'Checking…' : 'Response time'}</span>
        <button onClick={refresh} aria-label="Measure again" title="Measure again"><RefreshCw size={15} /></button>
      </div>
      <strong>{ms != null ? `${ms} ms` : messages[connection.status]}</strong>
      {samples.length > 0 && <>
        <div className="history-bars" aria-hidden="true">
          {samples.map((value, i) => (
            <span key={i} title={value + ' ms'} style={{ height: 100 * value / peak + '%' }} />
          ))}
        </div>
        <div className="sample-label">
          {samples.length > 1 ? `Min ${minimum} · Max ${peak} ms` : 'First sample'} · every 5 s
        </div>
      </>}
    </div>
  )
}

function Inspector({ connection, rows, theme, mode, onExpand }) {
  const [local, setLocal] = useState(null)
  const [atlas, setAtlas] = useState(null)
  const [places, setPlaces] = useState({})
  const onClose = () => onExpand(false)
  const dialog = useRef(null)
  useEffect(() => {
    const panel = dialog.current
    panel.showModal()
    return () => panel.close()
  }, [])
  const { visitor, colo, edge, preview, protocol, tls } = connection
  const { distance } = connection.route
  const distanceLabel = distance < 10 ? '< 10' : '≈ ' + (Math.round(distance / 10) * 10).toLocaleString()
  return (
    <dialog ref={dialog} className="inspector" aria-label="Connection details" onCancel={onClose}>
      <div className="inspector-switch">
        {Object.entries({ traffic: 'Traffic', atlas: 'RIPE Atlas', local: 'Local trace' }).map(([id, label]) =>
          <button key={id} aria-pressed={mode === id} onClick={() => {
            dialog.current.scrollTop = 0
            onExpand(id)
          }}>{label}</button>
        )}
        <button aria-label="Close map" onClick={onClose}><X size={17} /></button>
      </div>
      {mode === 'traffic' ? <div className="inspector-layout">
        <div className="large-map">
          <Globe theme={theme} connection={connection} expanded />
        </div>
        <div className="readings">
          <div className="endpoint">
            <span className="client-place">Your network</span>
            <strong>{locationName(visitor)}</strong>
            {visitor && <span>{coordinates(visitor)}</span>}
          </div>
          <div className="endpoint">
            <span className="edge-place">Cloudflare edge</span>
            <strong>{[edge?.city, colo].filter(Boolean).join(' · ') || 'Unknown edge'}</strong>
            {edge && <span>{coordinates(edge)}</span>}
          </div>
          <dl className="link-facts">
            {distance !== null && <div><dt>Direct distance</dt><dd>{distanceLabel} km</dd></div>}
            {protocol && <div><dt>Protocol</dt><dd>{protocol}</dd></div>}
            {tls && <div><dt>Encryption</dt><dd>{tls}</dd></div>}
          </dl>
          <ResponseHistory connection={connection} />
        </div>
        <Transfers rows={rows} />
        <p className="map-note">
          {preview ? 'Preview maps the local server’s Cloudflare connection. ' : 'Cloudflare estimates your network location from your IP. '}
          The line joins estimated endpoints. Intermediate relays are unknown. The chart times each full check.
        </p>
      </div> :
        <RouteExplorer key={mode} mode={mode} theme={theme} local={local} setLocal={setLocal}
          atlas={atlas} setAtlas={setAtlas} places={places} setPlaces={setPlaces} />
      }
    </dialog>
  )
}

export default function NetworkMap({ theme, connection, expanded, onExpand }) {
  const rows = useTransfers()
  return (
    <figure className="map">
      <Globe theme={theme} connection={connection} onExpand={onExpand} suspended={expanded} />
      <figcaption><Summary connection={connection} onExpand={() => onExpand('traffic')} /></figcaption>
      {expanded && <Inspector rows={rows} theme={theme} connection={connection} mode={expanded} onExpand={onExpand} />}
    </figure>
  )
}

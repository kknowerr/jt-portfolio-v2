import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight, FileUp, RefreshCw } from 'lucide-react'
import Globe from './Globe'
import { makeRoute, makeTraceRoute } from './globeRenderer'
import { parseTrace } from './traceImport'
import edges from './edges.json'
import './routes.css'

const emptyWorld = { route: makeRoute(null, null) }
const number = n => String(n).padStart(2, '0')
const timing = hop => hop.rtts.length ? Math.min(...hop.rtts) : null
const located = row => Number.isFinite(row.lat) && Number.isFinite(row.lon)
const cities = Object.entries(edges).sort((a, b) => a[1].city.localeCompare(b[1].city))

function formatTime(row) {
  const ms = timing(row)
  if (ms === null) return '—'
  if (row.under?.some((bound, i) => bound && row.rtts[i] === ms) || (row.lessThan && !row.under)) return '<' + ms + ' ms'
  return (ms < 10 ? ms.toFixed(2) : ms.toFixed(1)) + ' ms'
}

function dateLabel(value) {
  const date = new Date(value * 1000)
  if (value == null || !Number.isFinite(date.getTime())) return ''
  return date.toISOString().slice(0, 19).replace('T', ' ') + ' UTC'
}

function LocalImport({ onImport }) {
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  function load(content) {
    try {
      onImport(parseTrace(content))
    } catch (e) {
      setError(e.message)
    }
  }
  async function openFile(event) {
    const file = event.target.files[0]
    event.target.value = ''
    if (!file) return
    if (file.size > 131072) return setError('Choose a file up to 128 KiB.')
    try {
      load(await file.text())
    } catch {
      setError('Unable to read this file. Try pasting the trace.')
    }
  }
  return (
    <div className="import-view">
      <div>
        <div className="trace-kicker">Local trace</div>
        <h3>Map your route</h3>
        <p>Run the command for your device, then paste the output. You can also open a saved trace or a single RIPE Atlas result.</p>
        <dl>
          <dt>macOS / Linux</dt><dd>traceroute trevinnovations.com</dd>
          <dt>Windows</dt><dd>tracert trevinnovations.com</dd>
        </dl>
        <p>Your trace stays in this tab and clears when you close the inspector. You can place hops on the globe by choosing a city.</p>
      </div>
      <div className="paste-panel">
        <label htmlFor="trace-input">Traceroute output</label>
        <textarea id="trace-input" spellCheck="false" autoCorrect="off" autoComplete="off"
          placeholder="Paste a traceroute or tracert result…" value={text}
          onChange={event => { setText(event.target.value); setError('') }} />
        {error && <div className="trace-error" role="alert">{error}</div>}
        <div className="paste-actions">
          <label className="open-file"><FileUp size={15} /> Open file
            <input type="file" accept=".txt,.log,.json,text/plain,application/json" onChange={openFile} />
          </label>
          <button className="read-trace" disabled={!text.trim()} onClick={() => load(text)}>Read trace <ArrowUpRight size={15} /></button>
        </div>
      </div>
    </div>
  )
}

function HopChart({ hops, selected, select }) {
  const peak = Math.max(...hops.map(row => timing(row) ?? 0), 0.1)
  const levels = hops.map(row => timing(row) === null ? null : 90 - timing(row) / peak * 80)
  const chart = useRef(null)
  useEffect(() => {
    const box = chart.current
    const cell = box.scrollWidth / hops.length
    if (selected * cell > box.scrollLeft + box.clientWidth || (selected - 1) * cell < box.scrollLeft) {
      box.scrollLeft = (selected - .5) * cell - box.clientWidth / 2
    }
  }, [selected, hops.length])
  const step = 100 / hops.length
  let last = -1
  const lines = []
  for (const [i, y] of levels.entries()) {
    if (y === null) continue
    if (last >= 0) lines.push(<line key={i} x1={(last + .5) * step} y1={levels[last]} x2={(i + .5) * step} y2={y}
      vectorEffect="non-scaling-stroke" strokeDasharray={i - last > 1 ? '4 5' : undefined} />)
    last = i
  }
  return (
    <div className="hop-chart">
      <div className="trace-kicker">Round trip <small>Fastest reply · {formatTime(hops.find(h => h.hop === selected))}</small></div>
      <div className="chart-scroll" ref={chart}>
        <div className="hop-plot" style={{ minWidth: hops.length * 26 }}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">{lines}</svg>
          {hops.map((row, i) => (
            <button key={row.hop} aria-pressed={selected === row.hop}
              aria-label={'Select hop ' + row.hop + ', ' + (row.missing ? 'missing' : formatTime(row))}
              title={'Hop ' + row.hop + ' · ' + formatTime(row)} onClick={() => select(row.hop)}>
              <i className={levels[i] === null ? 'no-reply' : ''} style={{ top: (levels[i] ?? 90) + '%' }} />
              <span>{number(row.hop)}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  )
}

function nameOf(row) {
  if (row.missing) return 'Not recorded'
  if (row.private) return 'Private hop'
  return row.hostname || row.ip || (row.rtts.length ? 'Address hidden' : 'No reply')
}

function HopLog({ hops, selected, select }) {
  const ref = useRef(null)
  useEffect(() => {
    const box = ref.current
    const row = box.querySelector('[aria-pressed=true]')
    if (!row) return
    if (row.offsetTop < box.scrollTop) box.scrollTop = row.offsetTop
    else if (row.offsetTop + row.offsetHeight > box.scrollTop + box.clientHeight) {
      box.scrollTop = row.offsetTop + row.offsetHeight - box.clientHeight
    }
  }, [selected])
  return (
    <div className="hop-list">
      <div className="trace-kicker">Hop log <small>{hops.filter(h => h.rtts.length).length} / {hops.length} timed</small></div>
      <div className="hop-scroll" ref={ref}>
        {hops.map(row => (
          <button key={row.hop} className="hop-row" aria-pressed={selected === row.hop}
            onClick={() => select(row.hop)}>
            <span className="hop-id">{number(row.hop)}</span>
            <span className="hop-address">{nameOf(row)}</span>
            <span className="hop-ms">{formatTime(row)}</span>
            <small>{[row.city, row.provider || (row.asn && 'AS' + row.asn)].filter(Boolean).join(' · ')}</small>
          </button>
        ))}
      </div>
    </div>
  )
}

function HopDetail({ row, local, assign, select, last }) {
  return (
    <div className="hop-detail">
      <div className="detail-head">
        <span>Hop {number(row.hop)}</span>
        <button aria-label="Previous hop" disabled={row.hop === 1} onClick={() => select(row.hop - 1)}><ChevronLeft size={16}/></button>
        <button aria-label="Next hop" disabled={row.hop === last} onClick={() => select(row.hop + 1)}><ChevronRight size={16}/></button>
      </div>
      <strong>{row.provider || nameOf(row)}</strong>
      <div>{[row.asn && 'AS' + row.asn, row.provider || row.hostname ? row.ip : null].filter(Boolean).join(' · ')}</div>
      {row.responders?.length > 1 && <div>Responders · {row.responders.join(' / ')}</div>}
      <div>{row.rtts.length ? 'Replies · ' + row.rtts.map((v, i) =>
        (row.under?.[i] || (!row.under && row.lessThan && v === 1) ? '<' : '') + Number(v.toFixed(3))
      ).join(' / ') + ' ms' : row.missing ? 'This hop is absent from the trace.' : 'No round-trip time recorded.'}</div>
      {local && !row.missing && (row.ip || row.hostname || row.rtts.length) ? (
        <label className="place-hop">Map city
          <select value={row.metro || ''} onChange={e => assign(row.hop, e.target.value)}>
            <option value="">{located(row) && !row.metro ? row.city || 'Imported position' : 'Unassigned'}</option>
            {cities.map(([code, place]) => <option key={code} value={code}>{place.city} · {code}</option>)}
          </select>
        </label>
      ) : <div>{located(row) ? 'Estimated · ' + [row.city, row.country].filter(Boolean).join(', ') : 'Location unknown'}</div>}
    </div>
  )
}

const noPlaces = {}

function TraceBoard({ trace, local, theme, places = noPlaces, setPlaces }) {
  const [selected, select] = useState(() =>
    trace.hops.find(located)?.hop || trace.hops.find(h => h.rtts.length)?.hop || 1)
  const hops = useMemo(() => {
    const rows = new Map(trace.hops.map(hop => [hop.hop, hop]))
    return Array.from({ length: trace.hops.at(-1).hop }, (_, i) => {
      const row = rows.get(i + 1) || { hop: i + 1, missing: true, rtts: [] }
      const metro = places[row.hop]
      return metro ? { ...row, ...edges[metro], metro } : row
    })
  }, [trace, places])
  const mapped = useMemo(() => hops.filter(located), [hops])
  const route = useMemo(() => {
    const points = trace.source ? [{ ...trace.source, hop: 0 }, ...mapped] : mapped
    return points.length ? makeTraceRoute(points) : null
  }, [trace, mapped])
  function assign(hop, metro) {
    setPlaces(prev => ({ ...prev, [hop]: metro }))
  }
  return (
    <div className={'trace-grid' + (!route ? ' graph-only' : '')}>
      <div className="trace-left">
        {route && <div className="large-map trace-map">
          <Globe key={route.nodes.length} connection={{ route }} expanded theme={theme} selected={selected} onSelect={select} />
        </div>}
        <HopChart hops={hops} select={select} selected={selected} />
        {!route && <p className="trace-guide">This trace has no coordinates. Select a responding hop and choose a map city to place it on the globe.</p>}
      </div>
      <div className="trace-right">
        <HopLog hops={hops} selected={selected} select={select} />
        <HopDetail row={hops[selected - 1]} local={local} select={select} assign={assign} last={hops.length} />
      </div>
      <div className="trace-foot">
        <span>{mapped.length} of {hops.length} hops mapped · {local ? 'Dashed lines span gaps.' : 'Estimated locations. Dashed lines span gaps.'}</span>
        {local ? <span>Local only · Close to clear</span> :
          <span>Data from <a href={'https://atlas.ripe.net/measurements/' + trace.measurementId + '/'} target="_blank" rel="noreferrer">RIPE Atlas ↗</a> · <a href="https://ipmap.ripe.net/" target="_blank" rel="noreferrer">IPmap ↗</a> · <a href="https://stat.ripe.net/" target="_blank" rel="noreferrer">RIPEstat ↗</a></span>}
      </div>
    </div>
  )
}

function AtlasView({ theme, atlas, setAtlas }) {
  const [region, setRegion] = useState(atlas?.region || 'auto')
  const [error, setError] = useState(false)
  const [revision, setRevision] = useState(0)
  const trace = atlas?.region === region ? atlas.trace : null

  useEffect(() => {
    if (trace) return
    const controller = new AbortController()
    fetch('/api/atlas?region=' + region, { signal: controller.signal, credentials: 'omit', cache: 'no-store' })
      .then(async response => {
        if (!response.ok) throw new Error()
        const data = await response.json()
        if (!data.hops?.length || !data.source) throw new Error()
        if (!controller.signal.aborted) setAtlas({ region, trace: data, archived: Date.now() / 1000 - data.timestamp > 7200 })
      }).catch(() => {
        if (!controller.signal.aborted) setError(true)
      })
    return () => controller.abort()
  }, [region, revision, setAtlas, trace])

  function reload(next) {
    setError(false)
    setAtlas(null)
    setRegion(next)
    setRevision(i => i + 1)
  }
  return (
    <>
      <div className="trace-meta">
        <div>
          <div className="trace-kicker">{trace ?
            (atlas.archived ? 'Archived · ' : '') + (trace.reference ? 'Reference route' : 'Portfolio route')
            : 'RIPE Atlas'}</div>
          <h3>{trace ? 'Probe ' + trace.probeId + ' · ' + trace.source.country + ' → ' +
            (trace.reference ? 'Cloudflare DNS' : trace.target) : 'Public measurements'}</h3>
          {trace && <div className="trace-sub">{trace.source.asn && `AS${trace.source.asn} · `}{trace.protocol} · {trace.target} · {dateLabel(trace.timestamp)}
            {!trace.reached && ' · Destination unanswered'}</div>}
        </div>
        <div className="trace-tools">
          <select aria-label="Probe region" value={region} onChange={e => reload(e.target.value)}>
            <option value="auto">Nearby probe</option>
            <option value="us">Western US</option>
            <option value="eu">Europe</option>
            <option value="ap">East Asia</option>
            <option value="sa">South America</option>
          </select>
          <button aria-label="Refresh trace" disabled={!trace && !error} onClick={() => reload(region)}><RefreshCw size={15} /></button>
        </div>
      </div>
      {trace ? <>
        <p className="trace-guide">{trace.reference
          ? 'This public probe measured a route to Cloudflare DNS. Import a local trace to see your path to the portfolio.'
          : 'A public probe measured this route to the portfolio. Your own path may differ.'}</p>
        <TraceBoard trace={trace} theme={theme} />
      </> : <div className="atlas-wait" role="status">
        <Globe theme={theme} connection={emptyWorld} compact />
        <div className="trace-kicker">{error ? 'No trace available' : 'Reading RIPE Atlas…'}</div>
        {error ? <p><button onClick={() => reload(region)}>Try again</button> or import a local trace.</p>
          : <p>Checking for a public portfolio trace and a Cloudflare DNS reference.</p>}
      </div>}
    </>
  )
}

export default function RouteExplorer({ mode, theme, local, setLocal, atlas, setAtlas, places, setPlaces }) {
  if (mode === 'atlas') return <AtlasView theme={theme} atlas={atlas} setAtlas={setAtlas} />
  if (!local) return <LocalImport onImport={setLocal} />
  return (
    <>
      <div className="trace-meta">
        <div>
          <div className="trace-kicker">Imported trace</div>
          <h3>{local.target || 'Local route'}</h3>
          <div className="trace-sub">{dateLabel(local.timestamp) || 'Measurement time unavailable'}</div>
        </div>
        <button className="replace-trace" onClick={() => { setPlaces({}); setLocal(null) }}>Clear trace</button>
      </div>
      <TraceBoard trace={local} theme={theme} places={places} setPlaces={setPlaces} local />
    </>
  )
}

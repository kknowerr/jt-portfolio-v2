import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import Globe from './Globe'

const navigation = performance.getEntriesByType('navigation')[0]
const responseMs = navigation?.responseStart - navigation?.requestStart
const cached = navigation?.transferSize === 0 && navigation.decodedBodySize > 0
const documentTiming = cached ? 'cached' : responseMs > 0
  ? `first byte ${responseMs < 10 ? responseMs.toFixed(1) : Math.round(responseMs)} ms` : 'received'

// Pace the log for reading. Network and asset checks run concurrently.
const revealAt = [0, 350, 740, 1160, 1560, 1970, 2390, 2800]

function terminalSteps({ visitor, status, colo, edge, protocol, tls, ms, preview }) {
  const waiting = status === 'checking'
  const unknown = waiting ? 'pending' : status === 'offline' ? 'offline' : 'unavailable'
  const client = [visitor?.city, visitor?.country].filter(Boolean).join(', ')
  const mapped = visitor && edge
  const linked = status === 'connected'
  const session = [protocol, tls].filter(Boolean).join(' · ')
  return [
    [6, 'Initializing', 'opening link terminal', 'OK'],
    [20, 'Resolving client', 'resolving client network', visitor ? 'OK' : unknown],
    [46, visitor ? 'Client locked' : 'Client node', 'client node', client || unknown],
    [60, 'Host response', 'document received', documentTiming],
    [72, 'Mapping link', 'mapping global link', mapped ? `${visitor.country || 'client'} → ${colo}` : unknown],
    [82, tls ? 'Handshake OK' : 'Checking transport', preview ? 'upstream handshake' : 'TLS handshake', tls ? 'OK' : unknown],
    [92, 'Session details', preview ? 'upstream session' : 'session protocol', session || unknown],
    [100, linked ? 'Link established' : 'Portfolio ready', linked ? 'link established' : 'portfolio ready',
      linked ? `${ms} ms` : status === 'offline' ? 'offline' : 'local assets'],
  ]
}

export default function LinkTerminal({ theme, connection }) {
  const dialog = useRef(null)
  const [finished, setFinished] = useState(false)
  const [resources, setResources] = useState({})
  const [step, setStep] = useState(0)
  const [timedOut, setTimedOut] = useState(false)

  // Open before the first paint so the portfolio doesn't flash behind the terminal.
  useLayoutEffect(() => {
    const panel = dialog.current
    if (!panel) return

    panel.showModal()
    let cancelled = false
    const timers = revealAt.slice(1).map((at, index) => setTimeout(() => setStep(index + 1), at))
    timers.push(setTimeout(() => setTimedOut(true), 3600))
    const checks = {
      logo: document.querySelector('header img').decode(),
      type: document.fonts.load('650 32px "Space Grotesk Variable"'),
      terminal: document.fonts.load('14px "IBM Plex Mono"'),
    }

    async function check([name, resource]) {
      let status = 'ready'
      try {
        await resource
      } catch {
        status = 'fallback'
      }
      if (!cancelled) setResources(previous => ({ ...previous, [name]: status }))
    }

    Object.entries(checks).forEach(check)
    return () => {
      cancelled = true
      timers.forEach(clearTimeout)
      panel.close()
    }
  }, [finished])

  const checksDone = Object.keys(resources).length === 3 && connection.status !== 'checking'
  const complete = step === revealAt.length - 1 && (checksDone || timedOut)
  useEffect(() => {
    if (!complete || finished) return
    const exit = setTimeout(() => setFinished(true), 700)
    return () => clearTimeout(exit)
  }, [complete, finished])

  if (finished) return null

  const steps = terminalSteps(connection)
  const visible = steps.slice(0, complete ? steps.length : Math.min(step + 1, steps.length - 1))
  const [percent, stage] = visible.at(-1)
  const fonts = !resources.type || !resources.terminal ? 'loading'
    : resources.type === 'ready' && resources.terminal === 'ready' ? 'ready' : 'fallback'
  return (
    <dialog className="boot" ref={dialog} aria-label="Loading portfolio"
      onCancel={() => setFinished(true)} onClick={() => setFinished(true)}>
      <div className="boot-title">
        <span>TREVINO.SEC <b>// LINK TERMINAL</b></span>
        <button type="button" autoFocus>Skip ↗</button>
      </div>
      <div className="route">
        <span>Client<br />{step < 2 ? '…' : connection.visitor?.country || 'Browser'}</span>
        <Globe theme={theme} compact connection={connection} />
        <span>{connection.colo ? 'Edge' : 'Host'}<br />{step < 3 ? '…' : connection.colo || location.hostname}</span>
      </div>
      <div className="boot-log">
        {visible.map(([pct, , label, value]) => (
          <div key={pct}>
            <span>&gt; {label}</span>
            <span className="boot-leader" />
            <span title={value}>{value}</span>
          </div>
        ))}
      </div>
      <progress value={percent} max="100" aria-label="Terminal startup" aria-valuetext={stage} />
      <div className="boot-footer">
        <span role="status">{String(percent).padStart(2, '0')}% · {stage}</span>
        <span>logo {resources.logo || 'loading'} · fonts {fonts}</span>
      </div>
    </dialog>
  )
}

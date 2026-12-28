import { useEffect, useRef, useState } from 'react'
import Globe from './Globe'

const navigation = performance.getEntriesByType('navigation')[0]
const responseMs = navigation?.responseStart - navigation?.requestStart
const cached = navigation?.transferSize === 0 && navigation.decodedBodySize > 0

export default function LinkTerminal({ theme, connection }) {
  const dialog = useRef(null)
  const [finished, setFinished] = useState(false)
  const [resources, setResources] = useState({})

  useEffect(() => {
    const panel = dialog.current
    if (!panel) return

    panel.showModal()
    const started = performance.now()
    let cancelled = false
    let exitTimer
    const deadline = setTimeout(() => setFinished(true), 1450)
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
        status = 'unavailable'
      }
      if (!cancelled) setResources(previous => ({ ...previous, [name]: status }))
    }

    Promise.all(Object.entries(checks).map(check)).then(() => {
      if (cancelled) return
      const elapsed = performance.now() - started
      exitTimer = setTimeout(() => setFinished(true), Math.max(0, 1000 - elapsed))
    })

    return () => {
      cancelled = true
      clearTimeout(deadline)
      clearTimeout(exitTimer)
      panel.close()
    }
  }, [finished])

  if (finished) return null

  const results = Object.values(resources)
  const ready = results.filter(status => status === 'ready').length
  return (
    <dialog className="boot" ref={dialog} aria-label="Loading portfolio"
      onCancel={() => setFinished(true)} onClick={() => setFinished(true)}>
      <div className="boot-title">
        <span>TREVINO.SEC <b>// LINK TERMINAL</b></span>
        <button type="button" autoFocus>Skip ↗</button>
      </div>
      <div className="route">
        <span>Client<br />{connection.visitor?.country || 'Browser'}</span>
        <Globe theme={theme} compact connection={connection} />
        <span>{connection.colo ? 'Edge' : 'Host'}<br />{connection.colo || location.hostname}</span>
      </div>
      <div className="boot-log">
        <div>&gt; document received {cached ? '· cached' : responseMs > 0 &&
          `· first byte ${responseMs < 10 ? responseMs.toFixed(1) : Math.round(responseMs)} ms`}</div>
        <div>&gt; logo {resources.logo || 'loading'} · fonts {resources.type && resources.terminal
          ? [resources.type, resources.terminal].includes('unavailable') ? 'fallback' : 'ready'
          : 'loading'}</div>
      </div>
      <progress value={results.length} max="3" aria-label="Asset checks completed" />
      <div role="status">{ready === 3 ? 'Link established' : `${ready}/3 assets ready`}</div>
    </dialog>
  )
}

import { useEffect, useRef, useState } from 'react'
import { Crosshair, Maximize2, Minus, Pause, Play, Plus } from 'lucide-react'
import { drawGlobe, loadOutlines, WIDTH, HEIGHT } from './globeRenderer'

const motionPreference = window.matchMedia('(prefers-reduced-motion: reduce)')
const clamp = (value, min, max) => Math.min(max, Math.max(value, min))

function Tool({ label, icon: Icon, children, ...props }) {
  return (
    <button type="button" title={label} aria-label={label} {...props}>
      {children}
      <Icon size={16} strokeWidth={1.7} />
    </button>
  )
}

export default function Globe({ theme, connection, compact = false, expanded = false, onExpand, suspended, selected, onSelect }) {
  const { route, colo, pending } = connection
  const hits = useRef([])
  const repaint = useRef(null)
  const canvasRef = useRef(null)
  const camera = useRef(null)
  const drag = useRef(null)
  const [paused, setPaused] = useState(motionPreference.matches || expanded)
  const [zoom, setZoom] = useState(route.nodes?.length > 1 ? route.zoom : 1)
  const [outlines, setOutlines] = useState(null)
  const needOutlines = zoom > 1 && !outlines

  useEffect(() => {
    if (!needOutlines) return
    let active = true
    // If the map layer is unavailable offline, retain the built-in dot map.
    loadOutlines().then(data => {
      if (active) setOutlines(data)
    }).catch(() => {})
    return () => { active = false }
  }, [needOutlines])

  useEffect(() => {
    const update = () => setPaused(motionPreference.matches)
    motionPreference.addEventListener('change', update)
    return () => motionPreference.removeEventListener('change', update)
  }, [])

  useEffect(() => {
    const canvas = canvasRef.current
    const ctx = canvas.getContext('2d')
    if (!ctx || suspended) return
    const scale = compact ? 1 : Math.min(3, Math.max(2, window.devicePixelRatio || 1))
    if (canvas.width !== Math.round(WIDTH * scale)) {
      canvas.width = Math.round(WIDTH * scale)
      canvas.height = Math.round(HEIGHT * scale)
    }
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    if (camera.current?.route !== route) camera.current = { ...route.focus, route }
    const view = camera.current
    let frame
    let previous = null
    let visible = true

    function tick(now) {
      const elapsed = previous === null ? 0 : now - previous
      if (previous === null || elapsed >= 32) {
        if (!paused && !drag.current) {
          view.lon += Math.min(elapsed, 80) * 360 / 45000
        }
        previous = now
        hits.current = drawGlobe(ctx, { ...view, zoom }, route, {
          light: theme === 'light', compact, colo, outlines, pending, selected,
        })
      }
      if (!paused) frame = requestAnimationFrame(tick)
    }
    function update() {
      cancelAnimationFrame(frame)
      previous = null
      if (visible && !document.hidden) tick(performance.now())
    }
    repaint.current = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(update)
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      update()
    })
    observer.observe(canvas)
    document.addEventListener('visibilitychange', update)
    update()
    return () => {
      cancelAnimationFrame(frame)
      repaint.current = null
      observer.disconnect()
      document.removeEventListener('visibilitychange', update)
    }
  }, [theme, colo, pending, route, compact, suspended, paused, zoom, outlines, selected])

  function focus(scale = 1) {
    if (camera.current) Object.assign(camera.current, route.focus)
    setPaused(true)
    setZoom(scale)
    repaint.current?.()
  }

  function nudge(lon, lat) {
    const view = camera.current
    if (!view) return
    view.lon += lon / zoom
    view.lat = clamp(view.lat + lat / zoom, -90, 90)
    setPaused(true)
    repaint.current?.()
  }

  function startDrag(event) {
    if (!event.isPrimary || event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { x: event.clientX, y: event.clientY, id: event.pointerId }
  }

  function move(event) {
    if (event.pointerId !== drag.current?.id) return
    if (!drag.current.moved && Math.hypot(drag.current.x - event.clientX, drag.current.y - event.clientY) < 4) return
    drag.current.moved = true
    const sensitivity = 225 / event.currentTarget.clientWidth
    nudge((drag.current.x - event.clientX) * sensitivity, (event.clientY - drag.current.y) * sensitivity)
    drag.current.x = event.clientX
    drag.current.y = event.clientY
  }

  function pick(event) {
    if (!onSelect || !drag.current || drag.current.moved) return
    const rect = event.currentTarget.getBoundingClientRect()
    const scale = Math.min(rect.width / WIDTH, rect.height / HEIGHT)
    const x = (event.clientX - rect.left - rect.width / 2) / scale + WIDTH / 2
    const y = (event.clientY - rect.top - rect.height / 2) / scale + HEIGHT / 2
    const hit = hits.current?.find(mark => Math.hypot(x - mark.x, y - mark.y) < 15)
    if (hit) onSelect(hit.hop)
  }

  function toggleRotation() {
    if (paused && zoom > 1) setZoom(1)
    setPaused(value => !value)
  }

  function onKey(event) {
    const movement = {
      ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, 12], ArrowDown: [0, -12],
    }
    if (movement[event.key]) nudge(...movement[event.key])
    else if (event.key === 'Home') focus()
    else if (event.key === ' ') toggleRotation()
    else return
    event.preventDefault()
  }

  const surface = <canvas ref={canvasRef} className="globe" width={WIDTH} height={HEIGHT}
    aria-hidden={compact || undefined}
    {...(!compact && {
      tabIndex: 0,
      'aria-label': 'Connection globe. Drag or use arrow keys to rotate, Home to center, Space to pause or play.',
      onPointerDown: startDrag,
      onPointerMove: move,
      onPointerUp: pick,
      onLostPointerCapture: () => { drag.current = null },
      onKeyDown: onKey,
      onDoubleClick: () => focus(),
    })}
  />
  if (compact) return surface

  return (
    <>
      <div className="map-toolbar">
        <span className="map-title">{route.nodes ? 'Hop map' : 'World view'}</span>
        {expanded && <>
          <Tool label="Zoom out" icon={Minus} disabled={zoom <= 1}
            onClick={() => setZoom(value => Math.max(1, value / 2))} />
          <Tool label="Zoom in" icon={Plus} disabled={zoom >= 32}
            onClick={() => { setPaused(true); setZoom(value => Math.min(32, value * 2)) }} />
        </>}
        <Tool label="Center connection" icon={Crosshair} onClick={() => focus()} />
        <Tool label={paused ? 'Start rotation' : 'Pause rotation'} icon={paused ? Play : Pause}
          onClick={toggleRotation} />
        {!expanded && <>
          <button className="open-routes" onClick={() => onExpand('atlas')}>Routes</button>
          <Tool label="Expand map and inspect traffic" icon={Maximize2} onClick={() => onExpand('traffic')}>Traffic</Tool>
        </>}
      </div>
      <div className="map-stage">{surface}</div>
      {expanded && <div className="map-help">
        <span>Drag to rotate</span>
        {zoom > 1 && <span>{Math.round(zoom * 10) / 10}×</span>}
        {route.zoom > 1 && <button onClick={() => focus(zoom > 1 ? 1 : route.zoom)}>
          <Crosshair size={14} /> {zoom > 1 ? 'World view' : route.nodes ? 'Fit route' : 'Fit link'}
        </button>}
      </div>}
    </>
  )
}

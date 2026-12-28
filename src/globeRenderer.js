import land from './land.json'

const DEG = Math.PI / 180
const TAU = 2 * Math.PI
const RADIUS = 148
const EARTH_KM = 6371
const CENTER_X = 300
const CENTER_Y = 179
export const WIDTH = CENTER_X * 2
export const HEIGHT = CENTER_Y * 2

function unit(lat, lon) {
  const horizontal = Math.cos(lat * DEG)
  return [
    horizontal * Math.sin(lon * DEG),
    Math.sin(lat * DEG),
    horizontal * Math.cos(lon * DEG),
  ]
}

export async function loadOutlines() {
  const { default: outlines } = await import('./outlines.json')
  const vectors = paths => paths.map(path => path.map(([lat, lon]) => unit(lat, lon)))
  return { land: vectors(outlines.land), boundaries: vectors(outlines.boundaries) }
}

function locationVector({ lat, lon }) {
  return unit(lat, lon)
}

function toLocation([x, y, z]) {
  return { lat: Math.atan2(y, Math.hypot(x, z)) / DEG, lon: Math.atan2(x, z) / DEG }
}

const dots = []
for (const [lat, count, offset, runs] of land.rows) {
  for (let run = 0; run < runs.length; run += 2) {
    for (let sample = runs[run]; sample < runs[run + 1]; sample++) {
      dots.push(unit(lat, (sample + offset) * 360 / count - 180))
    }
  }
}

// Keep the geography static in world space. Only the camera turns.
const grid = []
for (let lat = -75; lat <= 75; lat += 15) {
  grid.push(Array.from({ length: 181 }, (_, i) => unit(lat, i * 2)))
}
for (let lon = -180; lon < 180; lon += 15) {
  grid.push(Array.from({ length: 91 }, (_, i) => unit(i * 2 - 90, lon)))
}

export function makeRoute(visitor, edge) {
  const from = visitor && locationVector(visitor)
  const to = edge && locationVector(edge)
  const focus = visitor || edge || { lat: 33.45, lon: -112.07 }
  const route = { from, to, focus, path: [], distance: null, zoom: 1 }
  if (!from || !to) return route

  // Great-circle interpolation keeps the connection short across the date line.
  const dot = from.reduce((sum, value, i) => sum + value * to[i], 0)
  const angle = Math.acos(Math.max(-1, Math.min(1, dot)))
  route.distance = Math.round(angle * EARTH_KM)
  route.zoom = Math.min(32, Math.max(1, 0.58 / Math.sin(angle / 2)))
  if (angle < 0.00001) return route

  let tangent = to.map((value, i) => value - dot * from[i])
  if (Math.hypot(...tangent) < 1e-8) tangent = unit(0, visitor.lon + 90)
  const length = Math.hypot(...tangent)
  for (let step = 0; step <= 80; step++) {
    const t = step / 80
    const point = from.map((value, i) =>
      value * Math.cos(t * angle) + tangent[i] / length * Math.sin(t * angle))
    if (step === 40) route.focus = toLocation(point)
    route.path.push(point)
  }
  return route
}

function projector(view) {
  const sinLon = Math.sin(view.lon * DEG)
  const cosLon = Math.cos(view.lon * DEG)
  const sinLat = Math.sin(view.lat * DEG)
  const cosLat = Math.cos(view.lat * DEG)
  const radius = RADIUS * view.zoom

  return ([x, y, z]) => {
    const planar = x * sinLon + z * cosLon
    return {
      x: CENTER_X + radius * (x * cosLon - z * sinLon),
      y: CENTER_Y - radius * (y * cosLat - planar * sinLat),
      depth: planar * cosLat + y * sinLat,
    }
  }
}

function circle(ctx, x, y, radius) {
  ctx.beginPath()
  ctx.arc(x, y, radius, 0, TAU)
}

function line(ctx, x, y, endX, endY) {
  ctx.moveTo(x, y)
  ctx.lineTo(endX, endY)
}

function drawScope(ctx, color) {
  ctx.save()
  ctx.translate(CENTER_X, CENTER_Y)
  for (let i = 0; i < 120; i++) {
    const major = i % 10 === 0
    ctx.strokeStyle = color(major ? 0.62 : 0.24)
    ctx.lineWidth = major ? 1.35 : 0.75
    ctx.beginPath()
    line(ctx, 158, 0, major ? 166 : 161, 0)
    ctx.stroke()
    ctx.rotate(TAU / 120)
  }
  ctx.restore()
}

function tracePaths(ctx, paths, project) {
  ctx.beginPath()
  for (const path of paths) {
    let visible = false
    for (const point of path) {
      const { x, y, depth } = project(point)
      if (depth > 0) {
        if (visible) ctx.lineTo(x, y)
        else ctx.moveTo(x, y)
      }
      visible = depth > 0
    }
  }
  ctx.stroke()
}

// At regional scales add finer graticules and a distance ruler at the center scale.
function drawRegion(ctx, project, view, color, light) {
  const { lat, lon, zoom } = view
  const step = zoom >= 16 ? 1 : 5
  const middleLat = Math.round(lat / step) * step
  const middleLon = Math.round(lon / step) * step
  const paths = []
  const span = Math.min(90, Math.ceil(170 / zoom))
  const extent = Math.min(180, span / Math.max(0.01, Math.cos(lat * DEG)))
  for (let delta = 0; delta <= span; delta += step) {
    for (const latitude of delta ? [middleLat - delta, middleLat + delta] : [middleLat]) {
      if (Math.abs(latitude) > 90) continue
      const path = []
      for (let x = -extent; x <= extent; x++) path.push(unit(latitude, middleLon + x))
      paths.push(path)
    }
  }
  for (let delta = 0; delta < extent; delta += step) {
    for (const longitude of delta ? [middleLon - delta, middleLon + delta] : [middleLon]) {
      const path = []
      for (let y = -span; y <= span; y++) {
        if (Math.abs(middleLat + y) <= 90) path.push(unit(middleLat + y, longitude))
      }
      paths.push(path)
    }
  }
  ctx.strokeStyle = color(0.14)
  tracePaths(ctx, paths, project)

  const pixelsPerKm = RADIUS * zoom / EARTH_KM
  const km = [100, 200, 500, 1000, 2000].find(length => length * pixelsPerKm >= 55)
  const start = 46
  const end = start + km * pixelsPerKm
  ctx.strokeStyle = ctx.fillStyle = light ? '#4d331e' : '#e9c5a7'
  ctx.beginPath()
  ctx.moveTo(start, HEIGHT - 22)
  ctx.lineTo(start, HEIGHT - 16)
  ctx.lineTo(end, HEIGHT - 16)
  ctx.lineTo(end, HEIGHT - 22)
  ctx.stroke()
  ctx.font = '14px "IBM Plex Mono", monospace'
  ctx.fillText(km + ' km', start, HEIGHT - 28)
}

function drawEarth(ctx, project, view, color, light, outlines) {
  const { zoom } = view
  const radius = RADIUS * zoom
  if (zoom === 1) drawScope(ctx, color)
  const glow = ctx.createRadialGradient(CENTER_X, CENTER_Y, radius * 0.7, CENTER_X, CENTER_Y, radius + 23)
  glow.addColorStop(0, color(0))
  glow.addColorStop(0.66, color(light ? 0.06 : 0.14))
  glow.addColorStop(1, color(0))
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, WIDTH, HEIGHT)

  circle(ctx, CENTER_X, CENTER_Y, radius)
  const shade = ctx.createLinearGradient(170, 38, 364, 298)
  shade.addColorStop(0, light ? '#f9efdf' : '#352016')
  shade.addColorStop(0.68, light ? '#f2eade' : '#171411')
  shade.addColorStop(1, light ? '#eadccc' : '#101110')
  ctx.fillStyle = shade
  ctx.fill()
  ctx.strokeStyle = color(0.46)
  ctx.lineWidth = 0.9
  ctx.stroke()

  ctx.strokeStyle = color(0.17)
  ctx.lineWidth = 0.75
  if (zoom >= 4) drawRegion(ctx, project, view, color, light)
  else tracePaths(ctx, grid, project)
  if (outlines && zoom > 1) {
    ctx.lineWidth = 1
    ctx.strokeStyle = color(0.6)
    tracePaths(ctx, outlines.land, project)
    ctx.strokeStyle = color(0.34)
    tracePaths(ctx, outlines.boundaries, project)
  }

  // Batch the land by illumination to avoid one draw call per dot.
  ctx.globalAlpha = Math.max(0.44, 1 / Math.sqrt(zoom))
  const layers = Array.from({ length: 12 }, () => new Path2D())
  for (const vector of dots) {
    const { x, y, depth } = project(vector)
    if (depth < 0.03 || x < -10 || x > WIDTH + 10 || y < -10 || y > HEIGHT + 10) continue
    const sun = (CENTER_X - x) * 0.0015 + (CENTER_Y - y) * 0.0022
    const layer = Math.max(0, Math.min(11, Math.floor(3 + 6 * depth + 12 * sun)))
    const size = (0.58 + depth * 0.8) * Math.min(1.65, Math.sqrt(zoom))
    layers[layer].moveTo(x + size, y)
    layers[layer].arc(x, y, size, 0, TAU)
  }
  layers.forEach((path, index) => {
    ctx.fillStyle = light
      ? `rgba(160, 53, 9, ${0.27 + index * 0.064})`
      : `rgba(255, ${102 + 6 * index}, ${44 + 5 * index}, ${0.22 + index * 0.07})`
    ctx.fill(path)
  })
  ctx.globalAlpha = 1
}

function drawBeacon(ctx, point, label, side, ink, edge, pending, compact, light) {
  if (point.depth <= 0) return
  const { x, y } = point
  if (x < 0 || x > WIDTH || y < 0 || y > HEIGHT) return
  ctx.save()
  ctx.globalAlpha = Math.min(1, point.depth * 6)
  ctx.strokeStyle = ink
  ctx.fillStyle = ink
  ctx.lineWidth = 1.25
  if (!compact) {
    const labelX = CENTER_X + side * 215
    const labelY = Math.max(32, Math.min(HEIGHT - 35, y + (edge ? 52 : -52)))
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + side * Math.min(48, Math.abs(labelX - x) / 2), labelY)
    ctx.lineTo(labelX, labelY)
    ctx.stroke()
    ctx.textAlign = side > 0 ? 'left' : 'right'
    ctx.font = 'bold 17px "IBM Plex Mono", monospace'
    ctx.fillText(label, labelX + side * 8, labelY + 5)
  }
  ctx.translate(x, y)
  if (edge) ctx.rotate(Math.PI / 4)
  const size = edge ? 6 : 3.5
  ctx.fillStyle = light ? '#fff6e6' : '#16130f'
  ctx.beginPath()
  if (edge) ctx.rect(-size, -size, size * 2, size * 2)
  else ctx.arc(0, 0, size, 0, TAU)
  ctx.lineWidth = 2.2
  if (pending) {
    ctx.shadowColor = ink
    ctx.shadowBlur = 9
  }
  ctx.fill()
  ctx.stroke()
  ctx.restore()
}

export function drawGlobe(ctx, view, route, { light, compact, colo, pending, outlines, selected }) {
  const color = alpha => light ? `rgba(146, 57, 24, ${alpha})` : `rgba(255, 135, 75, ${alpha})`
  const ink = light ? '#632507' : '#fff2cf'
  const cyan = light ? '#00535a' : '#82f3e2'
  const project = projector(view)
  ctx.clearRect(0, 0, WIDTH, HEIGHT)
  drawEarth(ctx, project, view, color, light, outlines)
  if (route.nodes) return drawTrace(ctx, route, project, selected, ink, cyan, light)
  // A surface distance guide between known endpoints, never a packet trace.
  if (route.path.length) {
    ctx.save()
    ctx.strokeStyle = cyan
    ctx.lineWidth = pending ? 2.5 : 1.6
    if (!pending) {
      ctx.globalAlpha = 0.85
      ctx.setLineDash([5, 4])
    }
    tracePaths(ctx, [route.path], project)
    ctx.restore()
  }
  const from = route.from && project(route.from)
  const to = route.to && project(route.to)
  const side = from && to && from.x > to.x ? 1 : -1
  if (to) drawBeacon(ctx, to, colo, -side, cyan, true, pending, compact, light)
  if (from) drawBeacon(ctx, from, 'YOU', side, ink, false, pending, compact, light)
}

// A link spans missing locations only as a dashed gap. A probe is hop zero.
export function makeTraceRoute(points) {
  let widest = makeRoute(points[0], null)
  const segments = []
  for (let i = 1; i < points.length; i++) {
    for (let j = 0; j < i; j++) {
      const pair = makeRoute(points[j], points[i])
      if (pair.distance > (widest.distance ?? 0)) widest = pair
      if (j === i - 1) segments.push({ path: pair.path, gap: points[i].hop - points[j].hop > 1 })
    }
  }
  return {
    focus: widest.focus,
    zoom: widest.distance ? widest.zoom : 8,
    nodes: points.map(point => ({ hop: point.hop, position: locationVector(point) })),
    segments,
  }
}

function drawTrace(ctx, route, project, selected, ink, cyan, light) {
  ctx.save()
  ctx.strokeStyle = cyan
  ctx.lineWidth = 1.7
  for (const segment of route.segments) {
    ctx.setLineDash(segment.gap ? [4, 4] : [])
    tracePaths(ctx, [segment.path], project)
    if (!segment.path.length) continue
    const start = project(segment.path[0])
    const end = project(segment.path.at(-1))
    if (start.depth <= 0 || end.depth <= 0 || Math.hypot(end.x - start.x, end.y - start.y) < 45) continue
    const mid = project(segment.path[40])
    ctx.save()
    ctx.translate(mid.x, mid.y)
    ctx.rotate(Math.atan2(end.y - start.y, end.x - start.x))
    ctx.setLineDash([])
    ctx.beginPath()
    ctx.moveTo(-4, -4)
    ctx.lineTo(1, 0)
    ctx.lineTo(-4, 4)
    ctx.stroke()
    ctx.restore()
  }
  ctx.setLineDash([])
  const visible = route.nodes.map(node => ({ ...project(node.position), hop: node.hop }))
    .filter(p => p.depth > 0 && p.x > 0 && p.x < WIDTH && p.y > 0 && p.y < HEIGHT)
  const groups = []
  for (const p of visible) {
    const near = groups.find(g => Math.hypot(p.x - g.x, p.y - g.y) < 14)
    if (near) near.ids.push(p.hop)
    else groups.push({ ...p, ids: [p.hop] })
  }
  const hits = []
  const background = light ? '#fff6e6' : '#16130f'
  const accent = light ? '#9d330b' : '#ff9255'
  const active = visible.find(p => p.hop === selected)
  const start = visible.find(p => p.hop === 0)
  const side = start && active && active.x < start.x ? -1 : 1
  if (start) drawBeacon(ctx, start, 'PROBE', -side, ink, false, false, false, light)
  if (active) drawBeacon(ctx, active, 'H' + String(selected).padStart(2, '0'), side, cyan, true, false, false, light)
  for (const group of groups) {
    const ids = group.ids.filter(id => id !== 0)
    if (!ids.length) continue
    const current = ids.indexOf(selected)
    const { x, y } = current >= 0 ? active : group
    hits.push({ x, y, hop: ids[(current + 1) % ids.length] })
    ctx.fillStyle = background
    ctx.strokeStyle = current >= 0 ? cyan : accent
    ctx.lineWidth = 1.6
    circle(ctx, x, y, current >= 0 ? 11 : 8)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = ctx.strokeStyle
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = 'bold 11px "IBM Plex Mono", monospace'
    ctx.fillText(String(current >= 0 ? selected : ids[0]), x, y)
    if (ids.length > 1) {
      ctx.fillStyle = background
      ctx.fillRect(x + 9, y - 20, 19, 13)
      ctx.fillStyle = ctx.strokeStyle
      ctx.fillText('+' + (ids.length - 1), x + 18, y - 13)
    }
  }
  ctx.restore()
  return hits
}

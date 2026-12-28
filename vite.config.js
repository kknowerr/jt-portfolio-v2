import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import worker from './worker.js'

const loopback = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])
const noStore = { 'Cache-Control': 'private, no-store' }

function installConnectionPreview(server) {
  let previewRegion
  server.middlewares.use(async (request, response, next) => {
    const path = request.url?.split('?', 1)[0]
    if (path !== '/api/connection' && path !== '/api/atlas') return next()

    const host = request.headers.host ?? ''
    const match = /^(localhost|127\.0\.0\.1|\[::1\])(?::(\d+))?$/i.exec(host)
    const port = Number(match?.[2] ?? (request.socket.encrypted ? 443 : 80))
    const forwarded = request.headers.forwarded || Object.keys(request.headers)
      .some(name => name.startsWith('x-forwarded-'))
    const fetchSite = request.headers['sec-fetch-site']
    const origin = `${request.socket.encrypted ? 'https' : 'http'}://${host}`
    if (!match || port !== request.socket.localPort ||
        !loopback.has(request.socket.remoteAddress) || !loopback.has(request.socket.localAddress) ||
        forwarded || (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') ||
        (request.headers.origin && request.headers.origin !== origin)) {
      response.writeHead(404, noStore).end()
      return
    }

    try {
      let cf
      if (request.method === 'GET' && path === '/api/connection') {
        const upstream = await fetch('https://workers.cloudflare.com/cf.json', {
          signal: AbortSignal.timeout(3000),
          redirect: 'error',
        })
        if (!upstream.ok) throw new Error('Cloudflare preview unavailable')
        cf = await upstream.json()
        // Use the same coarse starting region for the public probe selector.
        previewRegion = { latitude: cf.latitude, longitude: cf.longitude }
      }
      const result = await worker.fetch({
        url: origin + request.url,
        method: request.method,
        cf: cf ?? previewRegion,
      }, {})
      const body = await result.text()
      response.writeHead(result.status, {
        ...Object.fromEntries(result.headers),
        'X-Connection-Source': 'preview',
      }).end(body)
    } catch {
      response.writeHead(503, noStore).end()
    }
  })
}

const connectionPreview = {
  name: 'connection-preview',
  configureServer: installConnectionPreview,
  configurePreviewServer: installConnectionPreview,
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), connectionPreview],
  server: {
    host: true,        // listen on 0.0.0.0 so the browser reaches the container
    port: 5173,
    watch: {
      usePolling: true, // file change detection inside Docker volume mounts
    },
  },
})

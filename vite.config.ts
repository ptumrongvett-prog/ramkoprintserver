import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { printBridgeMiddleware } from './scripts/print-bridge.mts'

const host = process.env.TAURI_DEV_HOST
/** Cloudflare quick tunnel → Vite :1420 (see `npm run web:tunnel`). */
const tunnel = process.env.VITE_TUNNEL === '1' || process.env.VITE_TUNNEL === 'true'
/** Shop-floor LAN share: `VITE_LAN=1 npm run dev` → http://<this-pc>:1420 */
const lan = process.env.VITE_LAN === '1' || process.env.VITE_LAN === 'true'

/** Lets the browser build reach a :9100 printer, which it cannot do directly. */
const printBridge = {
  name: 'ramko-print-bridge',
  configureServer(server: { middlewares: { use: (fn: never) => void } }) {
    server.middlewares.use(printBridgeMiddleware() as never)
  },
}

export default defineConfig({
  plugins: [react(), printBridge],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    // Loopback by default; LAN share with VITE_LAN=1; Tauri may set TAURI_DEV_HOST.
    host: host || (lan ? true : '127.0.0.1'),
    // Allow *.trycloudflare.com (and any tunnel Host) — avoids Vite 403 on share links.
    allowedHosts: true,
    // Same-origin relay so the browser does not need cross-port Local Network Access.
    proxy: {
      '/__ramko/relay': {
        target: 'http://127.0.0.1:17777',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/__ramko\/relay/, '') || '/',
      },
    },
    hmr: tunnel
      ? {
          // Public HTTPS tunnel: browser uses wss on 443, cloudflared proxies to Vite.
          protocol: 'wss',
          clientPort: 443,
        }
      : host
        ? {
            protocol: 'ws',
            host,
            port: 1421,
          }
        : undefined,
    watch: {
      ignored: ['**/src-tauri/**'],
    },
  },
})

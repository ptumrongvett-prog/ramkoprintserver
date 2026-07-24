import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { printBridgeMiddleware } from './scripts/print-bridge.mts'

const host = process.env.TAURI_DEV_HOST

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
    host: host || false,
    hmr: host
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

/** Raw socket print — the same bytes the desktop app sends to port 9100. */

import net from 'node:net'

/**
 * Write `payload` to a printer's raw port and resolve once the socket drains.
 * Always settles: connect, write, and idle each have their own timeout, so a
 * powered-off printer fails fast instead of hanging the HTTP request.
 */
export function sendRawTcp({ host, port, payload, timeoutMs = 8000 }) {
  return new Promise((resolve, reject) => {
    const target = `${host}:${port}`
    const bytes = Buffer.from(payload, 'utf8')
    const startedAt = Date.now()
    let settled = false

    const socket = net.createConnection({ host, port })
    socket.setTimeout(timeoutMs)

    const guard = setTimeout(() => {
      fail(new Error(`Timed out after ${timeoutMs}ms talking to ${target}`))
    }, timeoutMs + 1000)

    function done(value) {
      if (settled) return
      settled = true
      clearTimeout(guard)
      socket.destroy()
      resolve(value)
    }

    function fail(err) {
      if (settled) return
      settled = true
      clearTimeout(guard)
      socket.destroy()
      reject(err)
    }

    socket.on('connect', () => {
      socket.write(bytes, (err) => {
        if (err) {
          fail(new Error(`Write to ${target} failed: ${err.message}`))
          return
        }
        // Half-close: the printer sees EOF, we still catch a late RST/error.
        socket.end(() => {
          done({ target, bytes: bytes.length, ms: Date.now() - startedAt })
        })
      })
    })

    socket.on('timeout', () => {
      fail(new Error(`No response from ${target} within ${timeoutMs}ms`))
    })

    socket.on('error', (err) => {
      fail(new Error(describe(err, target)))
    })
  })
}

function describe(err, target) {
  switch (err.code) {
    case 'ECONNREFUSED':
      return `${target} refused the connection — check the IP and that raw/9100 printing is enabled`
    case 'EHOSTUNREACH':
    case 'ENETUNREACH':
      return `${target} is unreachable from the relay host — check VLAN / Wi-Fi isolation`
    case 'ETIMEDOUT':
      return `${target} did not answer — printer off or wrong IP`
    case 'ENOTFOUND':
      return `Unknown host "${target}"`
    default:
      return `${target}: ${err.message}`
  }
}

const { app, BrowserWindow } = require('electron')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')

const mimeTypes = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
}

let server

function startLocalServer() {
  const root = path.join(app.getAppPath(), 'dist')

  server = http.createServer((request, response) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405).end()
      return
    }

    let pathname
    try {
      pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname)
    } catch {
      response.writeHead(400).end()
      return
    }

    const relativePath = pathname === '/' ? 'index.html' : pathname.slice(1)
    const filePath = path.resolve(root, relativePath)
    if (filePath !== root && !filePath.startsWith(`${root}${path.sep}`)) {
      response.writeHead(403).end()
      return
    }

    fs.stat(filePath, (statError, stats) => {
      if (statError || !stats.isFile()) {
        response.writeHead(404).end()
        return
      }

      response.writeHead(200, {
        'Content-Length': stats.size,
        'Content-Type': mimeTypes[path.extname(filePath)] || 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
      })
      if (request.method === 'HEAD') {
        response.end()
        return
      }

      const stream = fs.createReadStream(filePath)
      stream.on('error', () => response.destroy())
      stream.pipe(response)
    })
  })

  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', reject)
      const address = server.address()
      if (!address || typeof address === 'string') {
        reject(new Error('Could not start the local app server.'))
        return
      }
      resolve(`http://127.0.0.1:${address.port}`)
    })
  })
}

async function createWindow() {
  const url = await startLocalServer()
  const window = new BrowserWindow({
    width: 1180,
    height: 820,
    minWidth: 360,
    minHeight: 600,
    backgroundColor: '#fbfbfd',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  await window.loadURL(url)
}

app.whenReady().then(createWindow).catch((error) => {
  console.error('Could not start Sheldon File Converter:', error)
  app.quit()
})

app.on('window-all-closed', () => {
  server?.close()
  if (process.platform !== 'darwin') app.quit()
})

app.on('before-quit', () => server?.close())

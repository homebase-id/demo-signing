import react from '@vitejs/plugin-react'
import fs from 'node:fs'
import path from 'node:path'
import { loadEnv, type Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

// What pdf.js asks for by name while it reads a PDF: the app serves it, under pdfjs/, so that nothing comes from elsewhere
const pdfjsFolder = path.join(import.meta.dirname, 'node_modules/pdfjs-dist')
const pdfjsFiles = ['wasm', 'cmaps', 'standard_fonts']
  .flatMap((folder) => fs.readdirSync(path.join(pdfjsFolder, folder)).map((file) => `${folder}/${file}`))
  .filter((file) => !file.includes('quickjs')) // the scripts of a PDF are never run

const servePdfjsFiles: Plugin = {
  name: 'serve-pdfjs-files',
  generateBundle() {
    for (const file of pdfjsFiles) this.emitFile({ type: 'asset', fileName: `pdfjs/${file}`, source: fs.readFileSync(path.join(pdfjsFolder, file)) })
  },
  configureServer(server) {
    server.middlewares.use('/pdfjs/', (request, response, next) => {
      const file = (request.url ?? '').replace(/^\//, '').replace(/\?.*$/, '')
      if (!pdfjsFiles.includes(file)) return next()
      response.setHeader('Content-Type', file.endsWith('.wasm') ? 'application/wasm' : file.endsWith('.js') ? 'text/javascript' : 'application/octet-stream')
      fs.createReadStream(path.join(pdfjsFolder, file)).pipe(response)
    })
  },
}

// Homebase does not take localhost as an app's address, so the dev server's host name, port and certificate
// come from the environment (or .env.local): DEV_HOST, DEV_PORT, DEV_CERT and DEV_KEY. See the README.
export default defineConfig(({ command, mode }) => {
  const { DEV_HOST: host, DEV_PORT: port, DEV_CERT: cert, DEV_KEY: key } = loadEnv(mode, process.cwd(), 'DEV_')
  // The certificate is read for the dev server and the preview only: a wrong path must not break a test run or a build
  const serves = command === 'serve' && !process.env.VITEST
  const address = {
    host,
    port: port ? Number(port) : undefined,
    strictPort: !!port,
    allowedHosts: host ? [host] : undefined,
    https: serves && cert && key ? { cert: fs.readFileSync(cert), key: fs.readFileSync(key) } : undefined,
  }

  return {
    plugins: [react(), servePdfjsFiles],
    server: address,
    preview: address,
    test: {
      include: ['src/**/*.test.ts'],
      testTimeout: 20_000, // several identities, each with keys of its own, on a machine that does other things too
    },
  }
})

import react from '@vitejs/plugin-react'
import fs from 'node:fs'
import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'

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
    plugins: [react()],
    server: address,
    preview: address,
    test: {
      include: ['src/**/*.test.ts'],
    },
  }
})

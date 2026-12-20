import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { openDesignPlugin } from './server/plugin.ts'
import { DEFAULT_PORT } from './server/port.ts'

export default defineConfig({
  plugins: [react(), openDesignPlugin()],
  // The agent skills call the API on this port, so don't drift to another
  // one when it is taken: fail and say so instead.
  server: { port: DEFAULT_PORT, strictPort: true },
  preview: { port: DEFAULT_PORT, strictPort: true },
})

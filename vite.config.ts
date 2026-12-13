import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react';
import runtimeConfig from './vite-runtime-config.js'

// Dev server proxies API calls to the Spring Boot backend so the browser talks
// to a single origin during development.
export default defineConfig(() => {

  const apiBase = 'http://localhost:8090'

  return {
    plugins: [react(), runtimeConfig()],
    server: {
      port: 5200,
      // Fail loudly if 5200 is taken instead of silently moving to another port,
      // which would change the origin all relative API calls resolve against.
      strictPort: true,
      proxy: {
        // The housing-code library is ai-service (8096), not admin-portal-service — listed first so it wins.
        '/managehouselease/legal': {
          target: process.env.AI_SERVICE_DEV_TARGET ?? 'http://localhost:8096',
          changeOrigin: true,
          secure: false,
        },
        // Must match the API prefix the app actually calls (/managehouselease/*).
        '/managehouselease': {
          target: apiBase,
          changeOrigin: true,
          secure: false,
        },
      },
    },
  }
})

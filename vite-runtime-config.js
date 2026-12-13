/**
 * Build-once support: `vite build --mode artifact` (npm run build:artifact) makes a bundle with no
 * environment baked in, so the SAME dist/ can be deployed to test and then promoted to production.
 *
 * In artifact mode only:
 *  - every `import.meta.env.VITE_*` read in src/ is compiled to a lookup in `window.__APP_CONFIG__`
 *    (keys found by scanning src/, so a new VITE_ variable needs no change here);
 *  - index.html gets `<script src="/config.js">` before the app, and the deploy writes that file per
 *    environment (docker/entrypoint.sh in the web image, from the container's VITE_* env vars).
 *
 * Every other mode (npm run dev, npm run build) is untouched: values still come from .env files.
 * This file is copied as-is into rental-manager, admin-portal, contractor-ui and tenant-portal.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

export const ARTIFACT_MODE = 'artifact'

function viteKeysUsedIn(dir, found = new Set()) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) viteKeysUsedIn(path, found)
    else if (/\.(jsx?|tsx?|mjs)$/.test(name)) {
      for (const m of readFileSync(path, 'utf8').matchAll(/import\.meta\.env\.(VITE_[A-Z0-9_]+)/g)) found.add(m[1])
    }
  }
  return found
}

export default function runtimeConfig() {
  let active = false
  return {
    name: 'runtime-config',
    config(_config, { mode }) {
      active = mode === ARTIFACT_MODE
      if (!active) return
      const define = {}
      for (const key of viteKeysUsedIn(join(process.cwd(), 'src'))) {
        // esbuild only takes an entity name here, so no `|| {}` guard: an artifact served without
        // /config.js stops at load (TypeError) instead of quietly calling the wrong API.
        define[`import.meta.env.${key}`] = `globalThis.__APP_CONFIG__.${key}`
      }
      return { define }
    },
    transformIndexHtml() {
      if (!active) return
      // Classic (non-module) script: it runs before the deferred module bundle starts.
      return [{ tag: 'script', attrs: { src: '/config.js' }, injectTo: 'head-prepend' }]
    },
  }
}

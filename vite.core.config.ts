import { defineConfig } from 'vite'
import { resolve } from 'path'

// Framework-free core build — emits dist/core.js (ESM, no Vue). Runs AFTER vite.lib.config.ts,
// so it must not empty dist/.
export default defineConfig({
  build: {
    emptyOutDir: false,
    lib: {
      entry: resolve(__dirname, 'src/core.ts'),
      formats: ['es'],
      fileName: 'core'
    },
    rollupOptions: { external: ['three'] }
  }
})

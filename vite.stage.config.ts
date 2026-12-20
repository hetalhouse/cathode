import { defineConfig } from 'vite'
import { resolve } from 'path'

// Vue-free stage build — emits dist/stage.js (ESM, three external, no Vue). Runs AFTER vite.lib.config.ts,
// so it must not empty dist/.
export default defineConfig({
  build: {
    emptyOutDir: false,
    lib: {
      entry: resolve(__dirname, 'src/stage.ts'),
      formats: ['es'],
      fileName: 'stage'
    },
    rollupOptions: { external: ['three'] }
  }
})

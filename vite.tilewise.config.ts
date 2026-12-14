import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// Builds ONLY the Tilewise page for the site's /cathode/ folder (hetalhouse.github.io/cathode/tilewise.html) — an unlinked page,
// so the demo's own index.html is not part of this build. Output: dist-tilewise/ (tilewise.html + assets/…), safe to copy beside the demo.
export default defineConfig({
  plugins: [vue()],
  base: '/cathode/',
  build: { outDir: 'dist-tilewise', emptyOutDir: true, rollupOptions: { input: { tilewise: 'tilewise.html' } } },
})

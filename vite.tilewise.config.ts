import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// Builds ONE Tilewise page for the site's /cathode/ folder (hetalhouse.github.io/cathode/<page>.html) — unlinked pages, so the demo's own index.html is not part of this build.
// Each page is its own self-contained bundle (no shared chunk), so publishing one never changes the other's files.
//   npm run build:tilewise:pages     -> dist-tilewise/   (tilewise.html + assets/tilewise-<hash>.js)
//   npm run build:tilewise2:pages    -> dist-tilewise2/  (tilewise2.html + assets/tilewise2-<hash>.js)
const page = process.env.TILEWISE_PAGE ?? 'tilewise'

export default defineConfig({
  plugins: [vue()],
  base: '/cathode/',
  build: { outDir: `dist-${page}`, emptyOutDir: true, rollupOptions: { input: { [page]: `${page}.html` } } },
})

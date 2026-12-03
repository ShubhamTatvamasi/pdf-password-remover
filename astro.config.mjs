import { defineConfig } from 'astro/config';
import svelte from '@astrojs/svelte';
import sitemap from '@astrojs/sitemap';

export default defineConfig({
  site: 'https://shubhamtatvamasi.com',
  base: '/pdf-password-remover',
  trailingSlash: 'always',
  integrations: [svelte(), sitemap()],
  vite: {
    build: {
      // QPDF is intentionally lazy-loaded inside a worker only when needed.
      chunkSizeWarningLimit: 700,
    },
  },
});

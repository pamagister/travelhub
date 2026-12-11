import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// GitHub Pages project site: https://pamagister.github.io/travelhub/
// (see docs/foundation_plan.md §4/§10, P6-W04 verifies the deployed build).
export default defineConfig({
  base: '/travelhub/',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'TravelHub',
        short_name: 'TravelHub',
        lang: 'de',
        display: 'standalone',
        theme_color: '#0f766e',
        background_color: '#ffffff',
        start_url: '/travelhub/',
        scope: '/travelhub/',
        icons: [
          {
            src: 'icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any',
          },
        ],
      },
    }),
  ],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
  },
});

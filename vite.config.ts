import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// GitHub Pages project site: https://pamagister.github.io/travelhub/
export default defineConfig({
  base: '/travelhub/',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      workbox: {
        cleanupOutdatedCaches: true,
        // Precache the app shell and bundle so an offline reload works
        // after one online visit.
        globPatterns: ['**/*.{js,css,html,svg,png,ico}'],
        // Routing is hash-only (`#/g/<id>` lives in the fragment), so
        // deep links never reach the server with a path; this fallback
        // only serves the shell for plain navigations.
        navigateFallback: '/travelhub/index.html',
        runtimeCaching: [
          {
            // Never runtime-cache Firebase/Auth traffic (RTDB, Auth,
            // Google APIs): those must always hit the network.
            urlPattern: ({ url }) =>
              url.hostname.endsWith('firebasedatabase.app') ||
              url.hostname.endsWith('googleapis.com') ||
              url.hostname.endsWith('firebaseapp.com'),
            handler: 'NetworkOnly',
          },
        ],
      },
      manifest: {
        name: 'TravelHub',
        short_name: 'TravelHub',
        lang: 'de',
        display: 'standalone',
        theme_color: '#2060e3',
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
          {
            src: 'icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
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

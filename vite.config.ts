import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import browserslist from 'browserslist';
import { browserslistToTargets } from 'lightningcss';

/**
 * Supported browsers: every browser with WebGL 2 (needed by three.js).
 * JS is transpiled and CSS is lowered/prefixed for these targets.
 */
const BROWSERS = ['chrome >= 87', 'edge >= 88', 'firefox >= 78', 'safari >= 15', 'ios_saf >= 15', 'samsung >= 14', 'opera >= 73'];

// HTTPS is required by phones for camera, motion sensors + WebXR. Use `npm run dev -- --host`
// to open the game from a phone on the same Wi-Fi network.
export default defineConfig(({ mode, command }) => ({
  // Relative base so the built site works from any sub-folder, e.g. GitHub Pages
  // (https://<user>.github.io/<repo>/), without hard-coding the repository name.
  base: command === 'build' ? './' : '/',
  plugins: [react(), tailwindcss(), ...(mode === 'test' ? [] : [basicSsl()])],
  css: {
    transformer: 'lightningcss',
    lightningcss: { targets: browserslistToTargets(browserslist(BROWSERS)) },
  },
  build: {
    target: ['es2020', 'chrome87', 'edge88', 'firefox78', 'safari15', 'ios15'],
    cssMinify: 'lightningcss',
    chunkSizeWarningLimit: 1300,
    rollupOptions: {
      output: {
        // three.js changes rarely, so keeping it in its own file lets returning visitors reuse it from cache.
        manualChunks: (id: string) => (id.includes('node_modules/three/build/') ? 'three' : id.includes('node_modules/react') ? 'react' : undefined),
      },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
}));

import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import basicSsl from '@vitejs/plugin-basic-ssl';
import browserslist from 'browserslist';
import { browserslistToTargets } from 'lightningcss';

/**
 * Supported browsers: every browser with WebGL 2 (needed by three.js).
 * JS is transpiled and CSS is lowered/prefixed for these targets.
 */
/**
 * Serves MediaPipe's vision WASM runtime from our own site (dev) and copies it into the build,
 * so hand tracking works offline, behind firewalls that block CDNs, and from the service-worker cache.
 */
function mediapipeRuntime(): Plugin {
  const dir = fileURLToPath(new URL('./node_modules/@mediapipe/tasks-vision/wasm', import.meta.url));
  const files = ['vision_wasm_internal.js', 'vision_wasm_internal.wasm'];
  return {
    name: 'mediapipe-runtime',
    configureServer(server) {
      server.middlewares.use('/mediapipe/', (req, res, next) => {
        const f = files.find((n) => req.url?.startsWith('/' + n));
        if (!f) return next();
        res.setHeader('Content-Type', f.endsWith('.wasm') ? 'application/wasm' : 'text/javascript');
        res.end(readFileSync(resolve(dir, f)));
      });
    },
    generateBundle() {
      for (const f of files) this.emitFile({ type: 'asset', fileName: `mediapipe/${f}`, source: readFileSync(resolve(dir, f)) });
    },
  };
}

/** Tells the service worker which files this build consists of (path ? content hash). */
function serviceWorkerFiles(): Plugin {
  let dir = '';
  return {
    name: 'service-worker-files',
    apply: 'build',
    configResolved(config) {
      dir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const files: Record<string, string> = {};
      for (const e of readdirSync(dir, { recursive: true, withFileTypes: true })) {
        if (!e.isFile() || e.name === 'sw.js' || e.name === '.nojekyll') continue;
        const full = resolve(e.parentPath, e.name);
        files[full.slice(dir.length + 1).split(sep).join('/')] = createHash('sha256').update(readFileSync(full)).digest('hex').slice(0, 8);
      }
      const sw = resolve(dir, 'sw.js');
      const code = readFileSync(sw, 'utf8');
      const sorted = Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1)));
      if (!code.includes('const FILES = {};')) throw new Error('public/sw.js: FILES placeholder not found');
      writeFileSync(sw, code.replace('const FILES = {};', () => `const FILES = ${JSON.stringify(sorted)};`));
    },
  };
}

const BROWSERS = ['chrome >= 87', 'edge >= 88', 'firefox >= 78', 'safari >= 15', 'ios_saf >= 15', 'samsung >= 14', 'opera >= 73'];

// HTTPS is required by phones for camera, motion sensors + WebXR. Use `npm run dev -- --host`
// to open the game from a phone on the same Wi-Fi network.
export default defineConfig(({ mode, command }) => ({
  // Relative base so the built site works from any sub-folder, e.g. GitHub Pages
  // (https://<user>.github.io/<repo>/), without hard-coding the repository name.
  base: command === 'build' ? './' : '/',
  plugins: [react(), tailwindcss(), mediapipeRuntime(), serviceWorkerFiles(), ...(mode === 'test' ? [] : [basicSsl()])],
  css: {
    transformer: 'lightningcss',
    lightningcss: { targets: browserslistToTargets(browserslist(BROWSERS)) },
  },
  build: {
    outDir: 'docs',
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

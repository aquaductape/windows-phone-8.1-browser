import { defineConfig } from 'vite';
import solid from '@solidjs/vite-plugin';
import tailwind from '@tailwindcss/vite';
import {motionTables} from './tools/motion-tables.mjs';

const base = process.env.VITE_BASE || '/';

function prefixPublicAssets(prefix) {
  if (prefix === '/') return null;
  const clean = prefix.endsWith('/') ? prefix : `${prefix}/`;
  const rewrite = code => code.replace(/(["'`(]|src=)\/(native|fonts|media)\//g, `$1${clean}$2/`);
  return {
    name: 'prefix-public-assets',
    enforce: 'post',
    generateBundle(_options, bundle) {
      for (const item of Object.values(bundle)) {
        if (item.type === 'chunk') item.code = rewrite(item.code);
        else if (item.type === 'asset' && /\.(css|html)$/.test(item.fileName)) {
          const text = typeof item.source === 'string' ? item.source : Buffer.from(item.source).toString('utf8');
          item.source = rewrite(text);
        }
      }
    },
  };
}

export default defineConfig({
  base,
  plugins: [solid(), tailwind(), motionTables(), prefixPublicAssets(base)].filter(Boolean),
  // Trace resources contain HTML. Watching generated reports reloads the demo
  // during the very pointer path whose behavior the test is recording.
  server: {watch: {ignored: ['**/test-results*/**', '**/playwright-report*/**']}},
  build: {
    // Native import loads each requested app. Vite still loads its CSS before
    // rendering; the separate JS preload list and compatibility shim aren't needed.
    modulePreload: false, manifest: true, cssMinify: 'lightningcss', target: 'es2022'
  },
});

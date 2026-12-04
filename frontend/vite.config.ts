import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { compression } from 'vite-plugin-compression2';

const VENDOR_CHUNKS: Record<string, string> = {
  react: 'react_vendor',
  'react-dom': 'react_vendor',
  scheduler: 'react_vendor',
  'react-router': 'react_vendor',
  'react-router-dom': 'react_vendor',
  'date-fns': 'time_vendor',
  'date-fns-tz': 'time_vendor',
  '@vvo/tzdb': 'time_vendor',
  qrcode: 'qr_vendor'
};

export default defineConfig({
  plugins: [
    react(),
    compression({ algorithms: ['gzip', 'brotliCompress'] }),
    {
      name: 'defer-css-links',
      apply: 'build',
      transformIndexHtml(html) {
        return html.replace(
          /<link rel="stylesheet" crossorigin href="([^"]+\.css)">/g,
          '<link rel="preload" as="style" crossorigin href="$1" onload="this.onload=null;this.rel=\'stylesheet\'"><noscript><link rel="stylesheet" crossorigin href="$1"></noscript>'
        );
      }
    }
  ],
  server: {
    // Local development: the API is Cloudflare Pages Functions served by `wrangler pages dev`.
    proxy: {
      '/api': process.env.VITE_DEV_API_PROXY || 'http://127.0.0.1:8788'
    }
  },
  build: {
    modulePreload: false,
    rollupOptions: {
      output: {
        // Rolldown (Vite 8) only accepts the function form of manualChunks.
        manualChunks(id) {
          const match = /node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(id.replace(/\\/g, '/'));
          if (!match) return undefined;
          return VENDOR_CHUNKS[match[1]] ?? (match[1].startsWith('@radix-ui/') ? 'radix_vendor' : undefined);
        }
      }
    }
  },
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    include: ['src/test/**/*.{test,spec}.{ts,tsx}'],
    exclude: ['e2e/**']
  }
});

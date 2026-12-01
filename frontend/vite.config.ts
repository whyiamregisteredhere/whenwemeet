import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { compression } from 'vite-plugin-compression2';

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
        manualChunks: {
          react_vendor: ['react', 'react-dom', 'react-router-dom'],
          time_vendor: ['date-fns', 'date-fns-tz', '@vvo/tzdb'],
          radix_vendor: ['@radix-ui/react-select', '@radix-ui/react-icons'],
          qr_vendor: ['qrcode']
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

import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  build: {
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

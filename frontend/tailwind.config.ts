import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'sans-serif'],
        body: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'sans-serif']
      },
      fontSize: {
        'micro': ['0.5rem', { lineHeight: '0.75rem' }],     // 8px – tiny counters (P icons)
        '3xs': ['0.625rem', { lineHeight: '0.875rem' }],     // 10px – grid cells, row headers
        '2xs': ['0.6875rem', { lineHeight: '1rem' }],        // 11px – captions, metadata, labels
      },
      screens: {
        compact: '900px',
      },
      colors: {
        canvas: '#f6f7f3',
        ink: '#132320',
        accent: '#0f766e',
        soft: '#d9eee5',
        success: '#059669',   // emerald-600
        warning: '#d97706',   // amber-600
        danger: '#e11d48',    // rose-600
        info: '#0284c7',      // sky-600
        muted: '#64748b',     // slate-500
      },
      boxShadow: {
        panel: '0 16px 36px rgba(20, 47, 42, 0.08)'
      }
    }
  },
  plugins: []
} satisfies Config;

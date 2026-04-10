import type { Config } from 'tailwindcss';

export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        display: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'sans-serif'],
        body: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'sans-serif']
      },
      colors: {
        canvas: '#f6f7f3',
        ink: '#132320',
        accent: '#0f766e',
        soft: '#d9eee5'
      },
      boxShadow: {
        panel: '0 16px 36px rgba(20, 47, 42, 0.08)'
      }
    }
  },
  plugins: []
} satisfies Config;

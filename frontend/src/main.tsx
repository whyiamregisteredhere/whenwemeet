import React from 'react';
import ReactDOM from 'react-dom/client';

import App from './App';
import { I18nProvider } from './lib/i18n';
import { ThemeProvider } from './lib/theme';
import { migrateLegacyStorage } from './lib/legacyStorage';
import { reloadOnceForStaleChunks } from './lib/staleChunks';
import { bootTelegram } from './lib/telegram';
import './index.css';

migrateLegacyStorage();

// Vite fires this when a lazy chunk or its CSS fails to load, typically after a deploy.
window.addEventListener('vite:preloadError', (event) => {
  if (reloadOnceForStaleChunks()) event.preventDefault();
});

// Inside Telegram this loads the Mini App SDK first; on the website it returns at once.
void bootTelegram().finally(() => {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <ThemeProvider>
        <I18nProvider>
          <App />
        </I18nProvider>
      </ThemeProvider>
    </React.StrictMode>
  );
});

import React from 'react';
import ReactDOM from 'react-dom/client';

import App from './App';
import { I18nProvider } from './lib/i18n';
import { ThemeProvider } from './lib/theme';
import { UiTemplateProvider } from './lib/uiTemplate';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ThemeProvider>
      <UiTemplateProvider>
        <I18nProvider>
          <App />
        </I18nProvider>
      </UiTemplateProvider>
    </ThemeProvider>
  </React.StrictMode>
);

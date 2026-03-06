import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';

import { I18nProvider } from '../lib/i18n';
import { ThemeProvider } from '../lib/theme';
import { UiTemplateProvider } from '../lib/uiTemplate';
import { ThemeSwitcher } from '../components/ThemeSwitcher';

function renderHeaderControls() {
  return render(
    <ThemeProvider>
      <UiTemplateProvider>
        <I18nProvider>
          <ThemeSwitcher />
        </I18nProvider>
      </UiTemplateProvider>
    </ThemeProvider>
  );
}

describe('header control layout guards', () => {
  it('keeps segmented controls from using touch-target overflow sizing', () => {
    renderHeaderControls();

    for (const label of ['Auto', 'Light', 'Dark']) {
      expect(screen.getByRole('button', { name: label }).className).not.toContain('touch-target');
    }
  });
});

import { afterEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { I18nProvider } from '../lib/i18n';
import { UiTemplateProvider } from '../lib/uiTemplate';
import { UITemplateSwitcher } from '../components/UITemplateSwitcher';

function renderTemplateSwitcher() {
  return render(
    <UiTemplateProvider>
      <I18nProvider>
        <UITemplateSwitcher />
      </I18nProvider>
    </UiTemplateProvider>
  );
}

describe('UI template switcher', () => {
  afterEach(() => {
    window.localStorage.clear();
    delete document.documentElement.dataset.uiTemplate;
  });

  it('switches between classic, compact, and booking templates', async () => {
    const user = userEvent.setup();
    renderTemplateSwitcher();

    expect(document.documentElement.dataset.uiTemplate).toBe('classic');

    await user.click(screen.getByRole('button', { name: 'Compact' }));
    expect(document.documentElement.dataset.uiTemplate).toBe('compact');
    expect(window.localStorage.getItem('when2plan_ui_template')).toBe('compact');

    await user.click(screen.getByRole('button', { name: 'Booking' }));
    expect(document.documentElement.dataset.uiTemplate).toBe('booking');
    expect(window.localStorage.getItem('when2plan_ui_template')).toBe('booking');
  });

  it('restores persisted template on init', () => {
    window.localStorage.setItem('when2plan_ui_template', 'compact');
    renderTemplateSwitcher();

    expect(document.documentElement.dataset.uiTemplate).toBe('compact');
  });
});


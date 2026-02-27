import { afterEach, describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { I18nProvider } from '../lib/i18n';
import { UiTemplateProvider, useUiTemplate } from '../lib/uiTemplate';

function TemplateHarness() {
  const { template, setTemplate } = useUiTemplate();
  return (
    <div>
      <p data-testid="active-template">{template}</p>
      <button type="button" onClick={() => setTemplate('classic')}>
        Switch
      </button>
    </div>
  );
}

function renderTemplateHarness() {
  return render(
    <UiTemplateProvider>
      <I18nProvider>
        <TemplateHarness />
      </I18nProvider>
    </UiTemplateProvider>
  );
}

describe('UI template provider', () => {
  afterEach(() => {
    window.localStorage.clear();
    delete document.documentElement.dataset.uiTemplate;
  });

  it('stays on board template and ignores setTemplate calls', async () => {
    const user = userEvent.setup();
    renderTemplateHarness();

    expect(screen.getByTestId('active-template')).toHaveTextContent('workspace');
    expect(document.documentElement.dataset.uiTemplate).toBe('workspace');

    await user.click(screen.getByRole('button', { name: 'Switch' }));
    expect(screen.getByTestId('active-template')).toHaveTextContent('workspace');
    expect(document.documentElement.dataset.uiTemplate).toBe('workspace');
    expect(window.localStorage.getItem('when2plan_ui_template')).toBeNull();
  });

  it('ignores previously persisted template values', () => {
    window.localStorage.setItem('when2plan_ui_template', 'compact');
    renderTemplateHarness();

    expect(screen.getByTestId('active-template')).toHaveTextContent('workspace');
    expect(document.documentElement.dataset.uiTemplate).toBe('workspace');
  });
});

import { createContext, ReactNode, useContext, useEffect, useMemo, useState } from 'react';

export type UiTemplate = 'classic' | 'compact' | 'booking';

type UiTemplateValue = {
  template: UiTemplate;
  setTemplate: (template: UiTemplate) => void;
};

const STORAGE_KEY = 'when2plan_ui_template';

const DEFAULT_VALUE: UiTemplateValue = {
  template: 'classic',
  setTemplate: () => undefined
};

const UiTemplateContext = createContext<UiTemplateValue>(DEFAULT_VALUE);

function isUiTemplate(value: string | null): value is UiTemplate {
  return value === 'classic' || value === 'compact' || value === 'booking';
}

function detectInitialTemplate(): UiTemplate {
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (isUiTemplate(stored)) {
      return stored;
    }
  } catch {
    // ignore storage access errors
  }
  return 'classic';
}

export function UiTemplateProvider({ children }: { children: ReactNode }) {
  const [template, setTemplateState] = useState<UiTemplate>(() => detectInitialTemplate());

  const setTemplate = (next: UiTemplate) => {
    setTemplateState(next);
    try {
      window.localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // ignore storage write errors
    }
  };

  useEffect(() => {
    document.documentElement.dataset.uiTemplate = template;
  }, [template]);

  const value = useMemo<UiTemplateValue>(
    () => ({
      template,
      setTemplate
    }),
    [template]
  );

  return <UiTemplateContext.Provider value={value}>{children}</UiTemplateContext.Provider>;
}

export function useUiTemplate(): UiTemplateValue {
  return useContext(UiTemplateContext);
}


import { createContext, ReactNode, useContext, useEffect, useMemo } from 'react';

export type UiTemplate = 'classic' | 'compact' | 'booking' | 'workspace';

type UiTemplateValue = {
  template: UiTemplate;
  setTemplate: (template: UiTemplate) => void;
};

const DEFAULT_VALUE: UiTemplateValue = {
  template: 'workspace',
  setTemplate: () => undefined
};

const UiTemplateContext = createContext<UiTemplateValue>(DEFAULT_VALUE);

export function UiTemplateProvider({ children }: { children: ReactNode }) {
  const template: UiTemplate = 'workspace';
  const setTemplate = () => undefined;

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

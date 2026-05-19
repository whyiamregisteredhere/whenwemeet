import { useEffect, useState, type ComponentType } from 'react';

type TimezoneSelectComponent = ComponentType<{
  value: string;
  onChange: (value: string) => void;
  id?: string;
  autoOpen?: boolean;
  onAutoOpenConsumed?: () => void;
}>;

let timezoneSelectLoader: Promise<TimezoneSelectComponent> | null = null;

function loadTimezoneSelect(): Promise<TimezoneSelectComponent> {
  if (!timezoneSelectLoader) {
    timezoneSelectLoader = import('./TimezoneSelect').then((module) => module.TimezoneSelect);
  }
  return timezoneSelectLoader;
}

export function preloadTimezoneSelect(): Promise<TimezoneSelectComponent> {
  return loadTimezoneSelect();
}

export function LazyTimezoneSelect({
  value,
  onChange,
  id,
  placeholder
}: {
  value: string;
  onChange: (value: string) => void;
  id?: string;
  placeholder?: string;
}) {
  const [EnhancedTimezoneSelect, setEnhancedTimezoneSelect] = useState<TimezoneSelectComponent | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadTimezoneSelect().then((component) => {
      if (!cancelled) {
        setEnhancedTimezoneSelect(() => component);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (!EnhancedTimezoneSelect) {
    return (
      <div className="flex min-h-[42px] items-center rounded-xl border border-emerald-100 bg-canvas/30 px-3 text-xs text-slate-500">
        {placeholder || 'Loading timezone options...'}
      </div>
    );
  }

  return <EnhancedTimezoneSelect id={id} value={value} onChange={onChange} />;
}

type MobileActionBarProps = {
  primaryLabel: string;
  primaryAction?: () => void;
  primaryDisabled?: boolean;
  primaryFormId?: string;
  primaryType?: 'button' | 'submit';
  secondaryLabel?: string;
  secondaryAction?: () => void;
  secondaryDisabled?: boolean;
  statusText?: string;
  statusTone?: 'success' | 'error' | 'neutral';
  hidden?: boolean;
  /** When the parent already decides visibility by screen width, skip the CSS `sm:hidden` cut-off. */
  showOnAllWidths?: boolean;
};

export function MobileActionBar({
  primaryLabel,
  primaryAction,
  primaryDisabled,
  primaryFormId,
  primaryType = 'button',
  secondaryLabel,
  secondaryAction,
  secondaryDisabled,
  statusText,
  statusTone = 'success',
  hidden,
  showOnAllWidths = false
}: MobileActionBarProps) {
  if (hidden) {
    return null;
  }
  const statusClass =
    statusTone === 'error'
      ? 'text-rose-700'
      : statusTone === 'neutral'
        ? 'text-slate-600'
        : 'text-emerald-700';
  return (
    <div className={`sticky bottom-0 z-40 border-t border-emerald-100 bg-white/95 px-4 py-3 shadow-[0_-10px_22px_rgba(15,23,42,0.08)] backdrop-blur${showOnAllWidths ? '' : ' sm:hidden'}`}>
      {statusText ? <p className={`mb-2 text-center text-xs font-semibold ${statusClass}`}>{statusText}</p> : null}
      <div className="grid gap-2">
        <button
          type={primaryType}
          form={primaryFormId}
          onClick={primaryAction}
          disabled={primaryDisabled}
          className="touch-target h-12 w-full rounded-xl bg-accent text-sm font-semibold uppercase tracking-[0.08em] text-white disabled:opacity-60"
        >
          {primaryLabel}
        </button>
        {secondaryLabel ? (
          <button
            type="button"
            onClick={secondaryAction}
            disabled={secondaryDisabled}
            className="touch-target h-11 w-full rounded-xl border border-emerald-200 bg-white text-sm font-semibold text-ink disabled:opacity-60"
          >
            {secondaryLabel}
          </button>
        ) : null}
      </div>
    </div>
  );
}

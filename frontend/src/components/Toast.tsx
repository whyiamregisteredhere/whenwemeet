import { useEffect, useState } from 'react';

type Props = {
  message: string;
  visible: boolean;
  duration?: number;
  onDismiss: () => void;
};

export function Toast({ message, visible, duration = 1500, onDismiss }: Props) {
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (visible) {
      setShow(true);
      const timer = setTimeout(() => { setShow(false); onDismiss(); }, duration);
      return () => clearTimeout(timer);
    }
    setShow(false);
  }, [visible, duration, onDismiss]);

  if (!show) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-xl border border-emerald-200 bg-white px-4 py-2.5 text-sm font-semibold text-emerald-800 shadow-panel sm:bottom-6"
      style={{ animation: 'fadeInUp 0.2s ease-out' }}
    >
      {message}
    </div>
  );
}

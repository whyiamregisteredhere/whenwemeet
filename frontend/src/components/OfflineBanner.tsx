import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function OfflineBanner() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="alert"
      className="fixed left-0 right-0 top-0 z-50 bg-amber-600 px-4 py-2 text-center text-sm font-semibold text-white"
    >
      You are offline. Changes will sync when reconnected.
    </div>
  );
}

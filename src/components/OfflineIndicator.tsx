import React, { useEffect, useState } from 'react';
import { WifiOff } from 'lucide-react';

export default function OfflineIndicator() {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-4 left-4 right-4 sm:right-auto z-40 inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-amber-950 text-amber-100 border border-amber-700/80 text-xs font-medium shadow-lg"
    >
      <WifiOff className="h-4 w-4 shrink-0 text-amber-300" />
      <span>Offline mode — Password Lab, URL Cleaner, and JWT Inspector work locally.</span>
    </div>
  );
}

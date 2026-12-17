import React from 'react';
import { CloudOff, WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="no-print fixed bottom-20 lg:bottom-3 right-3 z-40 flex flex-col gap-2 items-end pointer-events-none">
      <div
        role="status"
        className="pointer-events-none inline-flex items-center gap-2 rounded-full border border-emerald-300 bg-emerald-50/95 px-3.5 py-2 text-xs font-bold text-emerald-950 shadow-lg"
      >
        <WifiOff className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
        <span>অফলাইন মোড · ফোনের স্টোরেজে সেভ হচ্ছে</span>
        <CloudOff className="h-3.5 w-3.5 text-emerald-700 shrink-0" />
      </div>
    </div>
  );
};

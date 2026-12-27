'use client';

import { useI18n } from '@/lib/i18n';
import { useEffect } from 'react';
import { CircleCheck as CheckCircle, X } from 'lucide-react';

interface ToastProps {
  message: string;
  onClose: () => void;
}

export default function Toast({ message, onClose }: ToastProps) {
  const { t } = useI18n();

  useEffect(() => {
    const timer = setTimeout(() => {
      onClose();
    }, 3000);

    return () => clearTimeout(timer);
  }, [onClose, message]);

  return (
    <div role="status" className="fixed bottom-4 right-4 z-50 animate-in slide-in-from-bottom-5 duration-300">
      <div className="bg-gray-800 border border-gray-700 rounded-lg shadow-lg p-4 flex items-center gap-3 min-w-[300px]">
        <CheckCircle className="h-5 w-5 text-green-500 flex-shrink-0" />
        <p className="text-white text-sm flex-1">{message}</p>
        <button
          onClick={onClose}
          className="text-gray-400 hover:text-gray-200 transition-colors"
          aria-label={t.closeNotification}
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

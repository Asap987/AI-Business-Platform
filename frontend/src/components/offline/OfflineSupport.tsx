"use client";

import { useEffect, useState } from "react";

export function OfflineSupport() {
  const [online, setOnline] = useState(true);

  useEffect(() => {
    const updateConnection = () => setOnline(navigator.onLine);
    updateConnection();

    window.addEventListener("online", updateConnection);
    window.addEventListener("offline", updateConnection);

    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
        // The application remains usable online if offline caching is unavailable.
      });
    }

    return () => {
      window.removeEventListener("online", updateConnection);
      window.removeEventListener("offline", updateConnection);
    };
  }, []);

  if (online) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-0 bottom-0 z-50 border-t border-warning/30 bg-warning-soft px-4 py-3 text-center text-sm font-medium text-ink shadow-pop"
    >
      You are offline. Only the cached app shell is available; live AI, calls, messages and cloud updates need an internet connection.
    </div>
  );
}

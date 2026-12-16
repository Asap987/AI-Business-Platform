"use client";

import type { ReactNode } from "react";
import { AuthProvider } from "@/providers/AuthProvider";
import { OfflineSupport } from "@/components/offline/OfflineSupport";

/** Single place to add app-wide providers and connection status. */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      {children}
      <OfflineSupport />
    </AuthProvider>
  );
}

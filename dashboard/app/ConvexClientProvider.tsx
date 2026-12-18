"use client";

import { ConvexProvider, ConvexReactClient } from "convex/react";
import { useMemo } from "react";

const url = process.env.NEXT_PUBLIC_CONVEX_URL;

export function ConvexClientProvider({ children }: { children: React.ReactNode }) {
  const client = useMemo(() => (url ? new ConvexReactClient(url) : null), []);
  if (!client) {
    return (
      <main className="grid min-h-screen place-items-center p-8 text-center text-slate-600">
        NEXT_PUBLIC_CONVEX_URL fehlt – das Dashboard ist noch nicht mit Convex verbunden.
      </main>
    );
  }
  return <ConvexProvider client={client}>{children}</ConvexProvider>;
}

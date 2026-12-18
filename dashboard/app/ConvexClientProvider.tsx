"use client";

import { ConvexProvider, ConvexReactClient } from "convex/react";

const url = process.env.NEXT_PUBLIC_CONVEX_URL;
// One client for the whole app, created once when the module loads.
const client = url ? new ConvexReactClient(url) : null;

export function ConvexClientProvider({ children }: { children: React.ReactNode }) {
  if (!client) {
    return (
      <main className="grid min-h-screen place-items-center p-8 text-center text-slate-600">
        NEXT_PUBLIC_CONVEX_URL fehlt – das Dashboard ist noch nicht mit Convex verbunden.
      </main>
    );
  }
  return <ConvexProvider client={client}>{children}</ConvexProvider>;
}

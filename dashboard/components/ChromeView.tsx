"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";

/** Live picture of the agent's own background Chrome. */
export function ChromeView() {
  const frame = useQuery(api.dashboard.frame);
  if (!frame) {
    return (
      <div className="grid flex-1 place-items-center p-6 text-center">
        <div>
          <p className="text-lg font-bold text-ink/70">Chrome</p>
          <p className="mt-1 text-sm text-muted">Hier siehst du live, was der Agent im Browser macht.</p>
        </div>
      </div>
    );
  }
  return (
    <div className="relative min-h-0 flex-1 overflow-hidden rounded-b-2xl bg-slate-100">
      {/* eslint-disable-next-line @next/next/no-img-element -- live JPEG from Convex */}
      <img src={frame.image} alt="Live-Bild vom Browser des Agenten" className="h-full w-full object-cover object-top" />
      {frame.caption && (
        <p className="absolute inset-x-3 bottom-3 rounded-lg bg-ink/80 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur">
          {frame.caption}
        </p>
      )}
    </div>
  );
}

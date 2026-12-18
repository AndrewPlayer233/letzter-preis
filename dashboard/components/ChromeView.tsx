"use client";

import { useMutation, useQuery } from "convex/react";
import { useEffect, useRef } from "react";
import { api } from "@/convex/_generated/api";

/**
 * Live picture of the agent's own background Chrome. The panel reports its size, and the
 * agent shapes its browser window to match – so the page fills the panel without being cut.
 */
export function ChromeView() {
  const frame = useQuery(api.dashboard.frame);
  const setSize = useMutation(api.dashboard.setChromeSize);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let last = { width: 0, height: 0 };
    const report = (force = false) => {
      // Only a visible dashboard on a big screen decides the size – a phone opening the page doesn't.
      if (document.visibilityState !== "visible" || window.innerWidth < 900) return;
      const { width, height } = el.getBoundingClientRect();
      if (width < 50 || height < 50) return;
      if (!force && Math.abs(width - last.width) < 4 && Math.abs(height - last.height) < 4) return;
      last = { width, height };
      void setSize({ width, height });
    };
    const soon = (force = false) => {
      clearTimeout(timer);
      timer = setTimeout(() => report(force), 300);
    };
    // Coming back to this window claims the size again (another screen may have reported meanwhile).
    const reclaim = () => soon(true);
    const observer = new ResizeObserver(() => soon());
    observer.observe(el);
    window.addEventListener("focus", reclaim);
    document.addEventListener("visibilitychange", reclaim);
    soon(true);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
      window.removeEventListener("focus", reclaim);
      document.removeEventListener("visibilitychange", reclaim);
    };
  }, [setSize]);

  return (
    <div ref={box} className="relative min-h-0 flex-1 overflow-hidden rounded-b-2xl bg-white">
      {frame ? (
        <>
          {/* Absolutely placed, so the picture can never push the panel bigger. */}
          {/* eslint-disable-next-line @next/next/no-img-element -- live JPEG from Convex */}
          <img
            src={frame.image}
            alt="Live-Bild vom Browser des Agenten"
            className="absolute inset-0 h-full w-full object-cover object-top"
          />
          {frame.caption && (
            <p className="absolute inset-x-3 bottom-3 rounded-lg bg-ink/80 px-3 py-1.5 text-xs font-semibold text-white backdrop-blur">
              {frame.caption}
            </p>
          )}
        </>
      ) : (
        <div className="absolute inset-0 grid place-items-center p-6 text-center">
          <div>
            <p className="text-lg font-bold text-ink/70">Chrome</p>
            <p className="mt-1 text-sm text-muted">Hier siehst du live, was der Agent im Browser macht.</p>
          </div>
        </div>
      )}
    </div>
  );
}

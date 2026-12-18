"use client";

import { useMutation, useQuery } from "convex/react";
import { useEffect, useRef } from "react";
import { api } from "@/convex/_generated/api";
import { usePresenter } from "@/lib/presenter";

/**
 * Live picture of the agent's own background Chrome. Only the presenter's screen reports
 * its panel size (the agent shapes its window to match). Every other screen shows the
 * whole picture scaled to fit – nothing is ever cut off.
 */
export function ChromeView() {
  const frame = useQuery(api.dashboard.frame);
  const task = useQuery(api.dashboard.current);
  const setSize = useMutation(api.dashboard.setChromeSize);
  const { key, isPresenter } = usePresenter();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = box.current;
    if (!el || !isPresenter) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let last = { width: 0, height: 0 };
    const report = (force = false) => {
      if (document.visibilityState !== "visible") return;
      const { width, height } = el.getBoundingClientRect();
      if (width < 50 || height < 50) return;
      if (!force && Math.abs(width - last.width) < 4 && Math.abs(height - last.height) < 4) return;
      last = { width, height };
      void setSize({ width, height, key }).catch(() => {});
    };
    const soon = (force = false) => {
      clearTimeout(timer);
      timer = setTimeout(() => report(force), 300);
    };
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
  }, [setSize, key, isPresenter]);

  // The label only while the agent works – and above the picture, never on top of it.
  const working = task?.status === "running" || task?.status === "queued";
  const caption = working && frame?.caption ? frame.caption : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-b-2xl">
      {caption && (
        <p className="flex items-center gap-2 border-b border-line bg-white px-3 py-1.5 text-xs font-semibold text-ink">
          <span className="h-1.5 w-1.5 flex-none animate-pulse rounded-full bg-brand" />
          <span className="truncate">{caption}</span>
        </p>
      )}
      <div ref={box} className="relative min-h-0 flex-1 bg-canvas">
        {frame ? (
          // Scaled to fit: on the presenter's screen it fills the panel exactly, elsewhere it is never cut.
          // eslint-disable-next-line @next/next/no-img-element -- live JPEG from Convex
          <img src={frame.image} alt="Live-Bild vom Browser des Agenten" className="absolute inset-0 h-full w-full object-contain" />
        ) : (
          <div className="absolute inset-0 grid place-items-center p-6 text-center">
            <div>
              <p className="text-lg font-bold text-ink/70">Chrome</p>
              <p className="mt-1 text-sm text-muted">Hier siehst du live, was der Agent im Browser macht.</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import { usePresenter } from "@/lib/presenter";
import { ConfirmDialog } from "./ConfirmDialog";

type Mode = "ai" | "game" | "real";

const MODES: { key: Mode; label: string; hint: string }[] = [
  { key: "ai", label: "AI sellers", hint: "AI sellers play the real listings" },
  { key: "game", label: "Live game (QR)", hint: "People become sellers via QR code" },
  { key: "real", label: "Real", hint: "Messages to real sellers – only after your click" },
];

export const REAL_WARNING = "Only use this feature if you really want to buy something!!!";

/** The three modes; "Real" needs a clear yes after a big warning. */
export function ModeSwitch() {
  const settings = useQuery(api.dashboard.settings);
  const setMode = useMutation(api.dashboard.setMode);
  const { key, isPresenter } = usePresenter();
  const [asking, setAsking] = useState(false);
  const [sure, setSure] = useState(false);
  const [pending, setPending] = useState<Mode | null>(null);
  const mode = settings?.mode ?? "ai";

  // Viewers see which mode runs, but cannot switch.
  if (!isPresenter && mode === "real") {
    const label = MODES.find((m) => m.key === mode)?.label ?? "";
    return (
      <span className="flex items-center gap-2 text-xs font-semibold text-muted">
        <span className={`rounded-lg px-2.5 py-1 ${mode === "real" ? "bg-rose-600 text-white" : "bg-canvas text-ink"}`}>{label}</span>
        <span className="rounded-full bg-canvas px-2 py-1">👀 Viewer</span>
      </span>
    );
  }

  const choose = (m: Mode) => {
    if (m === mode) return;
    if (m === "real" && !isPresenter) {
      window.alert("Real mode only runs on the owner's laptop – it writes to real sellers from their willhaben account. Try “AI sellers” or “Live game (QR)”!");
      return;
    }
    if (m === "real") {
      setSure(false);
      setAsking(true);
      return;
    }
    setPending(m); // every switch empties the dashboard for everyone – ask first
  };

  return (
    <>
      {pending && (
        <ConfirmDialog
          title={`Switch to “${MODES.find((m) => m.key === pending)?.label}”?`}
          text="This clears the dashboard for everyone. Are you sure?"
          confirmLabel="Yes, switch"
          onCancel={() => setPending(null)}
          onConfirm={() => {
            const next = pending;
            setPending(null);
            void setMode({ mode: next, key });
          }}
        />
      )}
      <div role="tablist" aria-label="Mode" className="flex rounded-xl bg-canvas p-0.5">
        {MODES.map((m) => (
          <button
            key={m.key}
            role="tab"
            aria-selected={mode === m.key}
            title={m.hint}
            onClick={() => choose(m.key)}
            className={`rounded-lg px-3 py-1 text-xs font-bold transition-colors ${
              mode === m.key ? (m.key === "real" ? "bg-rose-600 text-white" : "bg-white text-brand shadow-sm") : "text-muted hover:text-ink"
            }`}
          >
            {m.label}
          </button>
        ))}
      </div>

      {asking && (
        <div className="fixed inset-0 z-[1000] grid place-items-center bg-ink/50 p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-lg rounded-2xl border-2 border-rose-500 bg-white p-6 shadow-2xl">
            <p className="text-3xl">⚠️</p>
            <h2 className="mt-2 text-xl font-extrabold text-rose-700">{REAL_WARNING}</h2>
            <p className="mt-3 text-sm leading-relaxed text-ink/80">
              In real mode the agent messages <b>real people</b> on willhaben – <b>on its own</b>, from your
              willhaben account, all the way to a deal. Press “Stop” to halt it at any time. Only use it if you really
              want to buy the product – not to try things out. Switching it on also clears the dashboard for everyone.
            </p>
            <label className="mt-4 flex items-center gap-2 text-sm font-semibold">
              <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} className="h-4 w-4 accent-rose-600" />
              I really want to buy this product.
            </label>
            <div className="mt-5 flex justify-end gap-2">
              <button onClick={() => setAsking(false)} className="rounded-lg px-4 py-2 text-sm font-bold text-muted hover:bg-canvas">
                Cancel
              </button>
              <button
                disabled={!sure}
                onClick={async () => {
                  await setMode({ mode: "real", confirmReal: true, key });
                  setAsking(false);
                }}
                className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-40"
              >
                Turn on real mode
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/** A red strip under the header while the real mode is on – with "Stop" and the willhaben login. */
export function RealModeBanner() {
  const settings = useQuery(api.dashboard.settings);
  const stopReal = useMutation(api.dashboard.stopReal);
  const requestLogin = useMutation(api.dashboard.requestLogin);
  const { key, isPresenter } = usePresenter();
  if (settings?.mode !== "real") return null;
  const login = settings.login;
  const loginText =
    login === "ok"
      ? "✓ Logged in to willhaben"
      : login === "requested"
        ? "Opening a Chrome window …"
        : login === "open"
          ? "Log in in the Chrome window on the PC (maybe in the taskbar)"
          : login === "failed"
            ? "Login not detected"
            : "Not logged in to willhaben";
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 bg-rose-600 px-6 py-1.5 text-sm font-extrabold tracking-wide text-white">
      <span>
        ⚠️ REAL MODE · {REAL_WARNING} ·{" "}
        {settings.realStopped ? "Stopped – nothing more goes out." : "The agent messages real sellers on its own."}
      </span>
      <span className="rounded-full bg-white/15 px-3 py-0.5 font-bold">{loginText}</span>
      {isPresenter && login !== "ok" && login !== "requested" && login !== "open" && (
        <button onClick={() => void requestLogin({ key })} className="rounded-full bg-white px-3 py-0.5 font-bold text-rose-700">
          Log in to willhaben
        </button>
      )}
      {isPresenter && (
        <button
          onClick={() => void stopReal({ stopped: !settings.realStopped, key })}
          className="rounded-full bg-ink px-3 py-0.5 font-bold text-white ring-1 ring-white/40"
        >
          {settings.realStopped ? "▶ Resume" : "■ Stop"}
        </button>
      )}
    </div>
  );
}

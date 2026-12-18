"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import { usePresenter } from "@/lib/presenter";
import { ConfirmDialog } from "./ConfirmDialog";

type Mode = "ai" | "game" | "real";

const MODES: { key: Mode; label: string; hint: string }[] = [
  { key: "ai", label: "KI-Verkäufer", hint: "KI-Verkäufer spielen die echten Inserate" },
  { key: "game", label: "Live-Spiel (QR)", hint: "Menschen werden per QR-Code zu Verkäufern" },
  { key: "real", label: "Echt", hint: "Nachrichten an echte Verkäufer – nur nach deinem Klick" },
];

export const REAL_WARNING = "Only use this feature if you really want to buy something!!!";

/** The three modes; "Echt" needs a clear yes after a big warning. */
export function ModeSwitch() {
  const settings = useQuery(api.dashboard.settings);
  const setMode = useMutation(api.dashboard.setMode);
  const { key, isPresenter } = usePresenter();
  const [asking, setAsking] = useState(false);
  const [sure, setSure] = useState(false);
  const [pending, setPending] = useState<Mode | null>(null);
  const mode = settings?.mode ?? "ai";

  // Viewers see which mode runs, but cannot switch.
  if (!isPresenter) {
    const label = MODES.find((m) => m.key === mode)?.label ?? "";
    return (
      <span className="flex items-center gap-2 text-xs font-semibold text-muted">
        <span className={`rounded-lg px-2.5 py-1 ${mode === "real" ? "bg-rose-600 text-white" : "bg-canvas text-ink"}`}>{label}</span>
        <span className="rounded-full bg-canvas px-2 py-1">👀 Zuschauer</span>
      </span>
    );
  }

  const choose = (m: Mode) => {
    if (m === mode) return;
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
          title={`Zu „${MODES.find((m) => m.key === pending)?.label}“ wechseln?`}
          text="Das leert das Dashboard für alle. Wirklich?"
          confirmLabel="Ja, wechseln"
          onCancel={() => setPending(null)}
          onConfirm={() => {
            const next = pending;
            setPending(null);
            void setMode({ mode: next, key });
          }}
        />
      )}
      <div role="tablist" aria-label="Modus" className="flex rounded-xl bg-canvas p-0.5">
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
              Im Echt-Modus schreibt der Agent <b>echten Menschen</b> auf willhaben – <b>selbstständig</b>, über dein
              willhaben-Konto, bis zum Deal. Mit „Stopp“ hältst du ihn jederzeit an. Nutze ihn nur, wenn du das Produkt
              wirklich kaufen willst – nicht zum Ausprobieren. Das Einschalten leert außerdem das Dashboard für alle.
            </p>
            <label className="mt-4 flex items-center gap-2 text-sm font-semibold">
              <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} className="h-4 w-4 accent-rose-600" />
              Ich will das Produkt wirklich kaufen.
            </label>
            <div className="mt-5 flex justify-end gap-2">
              <button onClick={() => setAsking(false)} className="rounded-lg px-4 py-2 text-sm font-bold text-muted hover:bg-canvas">
                Abbrechen
              </button>
              <button
                disabled={!sure}
                onClick={async () => {
                  await setMode({ mode: "real", confirmReal: true, key });
                  setAsking(false);
                }}
                className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-40"
              >
                Echt-Modus einschalten
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/** A red strip under the header while the real mode is on – with "Stopp" and the willhaben login. */
export function RealModeBanner() {
  const settings = useQuery(api.dashboard.settings);
  const stopReal = useMutation(api.dashboard.stopReal);
  const requestLogin = useMutation(api.dashboard.requestLogin);
  const { key, isPresenter } = usePresenter();
  if (settings?.mode !== "real") return null;
  const login = settings.login;
  const loginText =
    login === "ok"
      ? "✓ Bei willhaben angemeldet"
      : login === "requested"
        ? "Chrome-Fenster öffnet sich …"
        : login === "open"
          ? "Melde dich im Chrome-Fenster auf dem PC an (evtl. in der Taskleiste)"
          : login === "failed"
            ? "Anmeldung nicht erkannt"
            : "Nicht bei willhaben angemeldet";
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 bg-rose-600 px-6 py-1.5 text-sm font-extrabold tracking-wide text-white">
      <span>
        ⚠️ ECHT-MODUS · {REAL_WARNING} ·{" "}
        {settings.realStopped ? "Gestoppt – es geht nichts mehr raus." : "Der Agent schreibt echten Verkäufern selbst."}
      </span>
      <span className="rounded-full bg-white/15 px-3 py-0.5 font-bold">{loginText}</span>
      {isPresenter && login !== "ok" && login !== "requested" && login !== "open" && (
        <button onClick={() => void requestLogin({ key })} className="rounded-full bg-white px-3 py-0.5 font-bold text-rose-700">
          Bei willhaben anmelden
        </button>
      )}
      {isPresenter && (
        <button
          onClick={() => void stopReal({ stopped: !settings.realStopped, key })}
          className="rounded-full bg-ink px-3 py-0.5 font-bold text-white ring-1 ring-white/40"
        >
          {settings.realStopped ? "▶ Weiter" : "■ Stopp"}
        </button>
      )}
    </div>
  );
}

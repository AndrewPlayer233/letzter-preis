"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";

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
  const [asking, setAsking] = useState(false);
  const [sure, setSure] = useState(false);
  const mode = settings?.mode ?? "ai";

  const choose = (m: Mode) => {
    if (m === "real" && !(mode === "real" && settings?.realConfirmed)) {
      setSure(false);
      setAsking(true);
      return;
    }
    void setMode({ mode: m });
  };

  return (
    <>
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
              Im Echt-Modus schreibt der Agent <b>echten Menschen</b> auf willhaben. Jede Nachricht geht erst raus, wenn du
              sie im Dashboard mit „Senden“ freigibst. Nutze ihn nur, wenn du das Produkt wirklich kaufen willst – nicht zum
              Ausprobieren.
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
                  await setMode({ mode: "real", confirmReal: true });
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

/** A red strip under the header while the real mode is on. */
export function RealModeBanner() {
  const settings = useQuery(api.dashboard.settings);
  if (settings?.mode !== "real") return null;
  return (
    <div className="bg-rose-600 px-6 py-1.5 text-center text-sm font-extrabold tracking-wide text-white">
      ⚠️ ECHT-MODUS · {REAL_WARNING} · Nichts geht ohne deinen Klick auf „Senden“ raus.
    </div>
  );
}

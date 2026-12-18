"use client";

import { useQuery } from "convex/react";
import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { api } from "@/convex/_generated/api";
import { euro } from "@/lib/display";

/** Live game on the big screen: the QR code to join, and who gets the most out of the agent. */
export function GamePanel() {
  const state = useQuery(api.game.state);
  const [url, setUrl] = useState("");
  const [svg, setSvg] = useState("");

  useEffect(() => {
    const target = `${window.location.origin}/spielen`;
    setUrl(target);
    void QRCode.toString(target, { type: "svg", margin: 1, color: { dark: "#0f172a", light: "#ffffff" } }).then(setSvg);
  }, []);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3">
      <div className="mx-auto w-full max-w-[220px] rounded-xl bg-white p-2 ring-1 ring-line">
        {/* The SVG comes from the qrcode library, built from our own address only. */}
        <div className="aspect-square w-full [&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />
      </div>
      <p className="mt-2 text-center text-xs font-bold text-ink">Scannen & Verkäufer werden</p>
      <p className="truncate text-center text-[11px] text-muted">{url.replace(/^https?:\/\//, "")}</p>
      <p className="mt-1 text-center text-[11px] text-muted">
        {state?.open ? `${state.players} spielen mit` : "Öffnet, sobald der Agent Inserate gefunden hat."}
      </p>

      <h3 className="mt-3 text-xs font-bold uppercase tracking-wide text-muted">Bestenliste · Schlag die KI</h3>
      {state && state.leaderboard.length > 0 ? (
        <ol className="mt-1.5 space-y-1">
          {state.leaderboard.map((p, i) => (
            <li key={i} className="flex items-center gap-2 rounded-lg border border-line px-2 py-1.5 text-sm">
              <span className={`grid h-5 w-5 flex-none place-items-center rounded-full text-[11px] font-extrabold ${i === 0 && p.percent !== null ? "bg-brand text-white" : "bg-canvas text-muted"}`}>
                {i + 1}
              </span>
              <span className="min-w-0 flex-1 truncate font-semibold">{p.name}</span>
              <span className="flex-none text-xs font-bold">
                {p.percent !== null
                  ? `${p.percent} % · ${euro(p.dealPrice)}`
                  : p.status === "scam"
                    ? "Scam erkannt 😄"
                    : p.belowFloor
                      ? "unter Mindestpreis"
                      : p.status === "running" || p.status === "waiting"
                        ? "verhandelt …"
                        : "kein Deal"}
              </span>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-1.5 text-xs text-muted">Noch niemand – sei die/der Erste!</p>
      )}
    </div>
  );
}

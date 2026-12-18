"use client";

import { useMutation, useQuery } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { euro } from "@/lib/display";
import { usePresenter } from "@/lib/presenter";
import { ConfirmDialog } from "./ConfirmDialog";
import { Listings } from "./Listings";

type Negotiation = Doc<"negotiations">;

const STATUS: Record<Negotiation["status"], { label: string; style: string }> = {
  waiting: { label: "ist beigetreten", style: "bg-amber-50 text-amber-700" },
  running: { label: "verhandelt …", style: "bg-brand-soft text-brand" },
  deal: { label: "Deal", style: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200" },
  walked: { label: "ausgestiegen", style: "bg-canvas text-muted" },
  scam: { label: "Scam erkannt", style: "bg-rose-50 text-rose-700 ring-1 ring-rose-200" },
  skipped: { label: "übersprungen", style: "bg-canvas text-muted" },
  draft: { label: "Entwurf – wartet auf deinen Klick", style: "bg-amber-50 text-amber-700 ring-1 ring-amber-200" },
  approved: { label: "wird gesendet …", style: "bg-brand-soft text-brand" },
  sent: { label: "gesendet ✓", style: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200" },
  failed: { label: "nicht gesendet", style: "bg-rose-50 text-rose-700 ring-1 ring-rose-200" },
  discarded: { label: "verworfen", style: "bg-canvas text-muted" },
};

/** Real mode: the drafted message waits for the presenter – "Senden" asks once more, then the agent sends. */
function RealActions({ n }: { n: Negotiation }) {
  const { key, isPresenter } = usePresenter();
  const approve = useMutation(api.dashboard.approveSend);
  const discard = useMutation(api.dashboard.discardDraft);
  const [asking, setAsking] = useState(false);
  if (n.status !== "draft") {
    return n.walkReason ? <p className="px-3 pb-2 text-[11px] text-muted">{n.walkReason}</p> : null;
  }
  const draft = n.pendingText ? (
    <div className="mx-3 mb-2 rounded-xl border border-dashed border-amber-300 bg-amber-50 px-3 py-2">
      <p className="text-[10px] font-bold uppercase tracking-wide text-amber-700">Entwurf – noch nicht gesendet</p>
      <p className="mt-0.5 whitespace-pre-wrap text-[13px] leading-snug">{n.pendingText}</p>
    </div>
  ) : null;
  if (!isPresenter)
    return (
      <>
        {draft}
        <p className="px-3 pb-2 text-[11px] text-muted">Wartet auf die Freigabe des Vorführers.</p>
      </>
    );
  return (
    <>
    {draft}
    <div className="flex gap-2 border-t border-line px-3 py-2">
      <button onClick={() => setAsking(true)} className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-bold text-white">
        Senden
      </button>
      <button onClick={() => void discard({ negotiationId: n._id, key })} className="rounded-lg border border-line px-3 py-1.5 text-xs font-bold">
        Verwerfen
      </button>
      {n.url && (
        <a href={n.url} target="_blank" rel="noreferrer" className="ml-auto self-center text-xs font-semibold text-brand">
          Inserat ↗
        </a>
      )}
      {asking && (
        <ConfirmDialog
          title="An einen echten Verkäufer senden?"
          text="Only use this feature if you really want to buy something!!! Diese Nachricht geht an einen echten Menschen auf willhaben. Der Agent tippt genau diesen Text und schickt ihn ab – dafür musst du im Agenten-Chrome bei willhaben eingeloggt sein."
          confirmLabel="Ja, wirklich senden"
          onCancel={() => setAsking(false)}
          onConfirm={() => {
            setAsking(false);
            void approve({ negotiationId: n._id, key });
          }}
        />
      )}
    </div>
    </>
  );
}

function Tile({ n }: { n: Negotiation }) {
  const s = STATUS[n.status];
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    end.current?.scrollIntoView({ block: "nearest" });
  }, [n.lines.length]);
  return (
    <article
      className={`flex min-h-0 flex-col rounded-xl border bg-white ${
        n.status === "deal" ? "border-emerald-300" : n.status === "scam" ? "border-rose-300" : "border-line"
      }`}
    >
      <header className="flex items-center gap-2 border-b border-line px-3 py-2">
        <span className="grid h-7 w-7 flex-none place-items-center rounded-full bg-ink text-xs font-extrabold text-white">
          {n.sellerName.slice(0, 1)}
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold leading-tight">{n.sellerName}</p>
          <p className="truncate text-[11px] text-muted" title={n.title}>
            {n.title}
          </p>
        </div>
        <span className={`flex-none rounded-full px-2 py-0.5 text-[11px] font-bold ${s.style}`}>
          {n.status === "deal" && n.dealPrice !== null ? `Deal ${euro(n.dealPrice)}` : s.label}
        </span>
      </header>
      <div className="flex flex-wrap gap-x-3 gap-y-0.5 px-3 pt-1.5 text-[11px] text-muted">
        <span>
          Inserat <b className="text-ink">{euro(n.askingPrice)}</b>
        </span>
        {n.lastOffer !== null && (
          <span>
            Angebot <b className="text-brand">{euro(n.lastOffer)}</b>
          </span>
        )}
        {n.sellerAsk !== null && n.status !== "deal" && (
          <span>
            Verkäufer <b className="text-ink">{euro(n.sellerAsk)}</b>
          </span>
        )}
        {n.walkReason && n.kind !== "real" && <span className="text-ink/70">· {n.walkReason}</span>}
      </div>
      <div className="min-h-[7rem] flex-1 space-y-1.5 overflow-y-auto px-3 py-2">
        {n.lines.length === 0 && <p className="text-xs text-muted">schreibt die erste Nachricht …</p>}
        {n.lines.map((l, i) => (
          <div key={i} className={`flex ${l.role === "buyer" ? "justify-end" : "justify-start"}`}>
            <p
              className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3 py-1.5 text-[13px] leading-snug ${
                l.role === "buyer" ? "rounded-br-md bg-brand text-white" : "rounded-bl-md bg-canvas"
              }`}
            >
              {l.text}
            </p>
          </div>
        ))}
        <div ref={end} />
      </div>
      {n.kind === "real" && <RealActions n={n} />}
    </article>
  );
}

/** The negotiations as tiles with the live chat, the listings below. */
export function Negotiations() {
  const negotiations = useQuery(api.dashboard.negotiations);
  const [showAll, setShowAll] = useState(false);
  if (!negotiations || negotiations.length === 0) return <Listings />;
  const order = { draft: 0, approved: 0, sent: 1, deal: 1, running: 2, waiting: 3, failed: 4, scam: 4, walked: 5, skipped: 6, discarded: 7 } as const;
  const sorted = [...negotiations].sort((a, b) => order[a.status] - order[b.status]);
  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
      <div className="grid auto-rows-[minmax(15rem,auto)] grid-cols-[repeat(auto-fill,minmax(270px,1fr))] gap-3 p-4">
        {sorted.map((n) => (
          <Tile key={n._id} n={n} />
        ))}
      </div>
      <button
        onClick={() => setShowAll((x) => !x)}
        className="mx-4 mb-2 self-start rounded-lg px-2 py-1 text-xs font-semibold text-muted hover:bg-canvas hover:text-ink"
      >
        {showAll ? "Alle Inserate ausblenden" : "Alle gefundenen Inserate zeigen"}
      </button>
      {showAll && <Listings />}
    </div>
  );
}

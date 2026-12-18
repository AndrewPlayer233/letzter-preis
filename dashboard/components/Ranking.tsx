"use client";

import { useQuery } from "convex/react";
import { useState } from "react";
import { api } from "@/convex/_generated/api";
import { euro, SAFETY_STYLE, safetyText } from "@/lib/display";
import { rank, sortedOut, type SortKey } from "@/lib/ranking";

const SORTS: { key: SortKey; label: string }[] = [
  { key: "price", label: "Price" },
  { key: "safety", label: "Safety" },
];

/** Best listings first – by price or by safety. Sorted-out listings stay visible below, with the reason. */
export function Ranking() {
  const rows = useQuery(api.dashboard.listings);
  const negotiations = useQuery(api.dashboard.negotiations);
  const [by, setBy] = useState<SortKey>("price");

  // A deal replaces the asking price; a seller caught scamming drops out of the ranking.
  const byAd = new Map((negotiations ?? []).map((n) => [n.adId, n]));
  const listings = rows?.map((l) => {
    const n = byAd.get(l.adId);
    const deal = n?.status === "deal" ? n.dealPrice : null;
    return {
      ...l,
      asking: l.price,
      deal,
      price: deal ?? l.price,
      skip: l.skip ?? (n?.status === "scam" ? "Scam detected (prepayment/link)" : null),
    };
  });

  if (!listings || listings.length === 0) {
    return (
      <div className="grid flex-1 place-items-center p-6 text-center">
        <div>
          <p className="text-lg font-bold text-ink/70">Ranking</p>
          <p className="mt-1 text-sm text-muted">Best listings first – by price or safety.</p>
        </div>
      </div>
    );
  }

  // Once the agent has read listings closely, the ranking shows only those (and deals).
  const readAny = listings.some((l) => l.checked === "done");
  const known = readAny ? listings.filter((l) => l.checked === "done" || l.deal !== null) : listings;
  const unread = readAny ? listings.filter((l) => !(l.checked === "done" || l.deal !== null) && !l.skip).length : 0;
  const ranked = rank(known, by);
  const out = sortedOut(listings);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center gap-2 px-3 pt-3">
        <div role="tablist" aria-label="Sort by" className="flex rounded-lg bg-canvas p-0.5">
          {SORTS.map((s) => (
            <button
              key={s.key}
              role="tab"
              aria-selected={by === s.key}
              onClick={() => setBy(s.key)}
              className={`rounded-md px-3 py-1 text-xs font-bold transition-colors ${
                by === s.key ? "bg-white text-brand shadow-sm" : "text-muted hover:text-ink"
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
        <span className="ml-auto text-xs text-muted">{ranked.length} candidates</span>
      </div>

      <ol className="min-h-0 flex-1 space-y-1.5 overflow-y-auto p-3">
        {ranked.map((l, i) => (
          <li key={l._id}>
            <a
              href={l.url}
              target="_blank"
              rel="noreferrer"
              className="flex items-start gap-2.5 rounded-xl border border-line p-2 transition-colors hover:border-brand"
            >
              <span
                className={`mt-0.5 grid h-6 w-6 flex-none place-items-center rounded-full text-xs font-extrabold ${
                  i === 0 ? "bg-brand text-white" : "bg-canvas text-muted"
                }`}
              >
                {i + 1}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{l.title}</p>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1">
                  {l.deal !== null ? (
                    <>
                      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-extrabold text-emerald-700 ring-1 ring-emerald-200">
                        Deal {euro(l.deal)}
                      </span>
                      <span className="text-xs text-muted line-through">{euro(l.asking)}</span>
                    </>
                  ) : (
                    <span className="text-sm font-extrabold text-brand">{euro(l.price)}</span>
                  )}
                  {l.safetyLabel && (
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ${SAFETY_STYLE[l.safetyLabel]}`}>
                      {safetyText(l.safetyLabel)} · {l.safety}
                    </span>
                  )}
                </div>
                {l.reasons && l.reasons.length > 0 && (
                  <p className="mt-0.5 truncate text-[11px] text-muted" title={l.reasons.join(" · ")}>
                    {l.reasons.join(" · ")}
                  </p>
                )}
              </div>
            </a>
          </li>
        ))}

        {unread > 0 && (
          <li className="px-1 pt-1 text-[11px] text-muted">{unread} more not read closely yet</li>
        )}
        {out.length > 0 && (
          <li className="pt-1">
            <details className="rounded-xl border border-dashed border-line p-2 text-xs text-muted">
              <summary className="cursor-pointer font-semibold">{out.length} filtered out</summary>
              <ul className="mt-1.5 space-y-1">
                {out.map((l) => (
                  <li key={l._id} className="flex items-center justify-between gap-2">
                    <span className="truncate">{l.title}</span>
                    <span className="flex-none rounded-full bg-canvas px-2 py-0.5 font-semibold">{l.skip}</span>
                  </li>
                ))}
              </ul>
            </details>
          </li>
        )}
      </ol>
    </div>
  );
}

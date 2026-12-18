"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Doc } from "@/convex/_generated/dataModel";
import { euro, SAFETY_STYLE, safetyText } from "@/lib/display";

type Listing = Doc<"listings">;

/** Everything the agent knows about a listing, for the tooltip. */
function details(l: Listing): string {
  if (l.skip) return `Filtered out: ${l.skip}`;
  const lines = [...(l.reasons ?? [])];
  const s = l.steckbrief;
  if (s) {
    lines.push(`Variant: ${s.variant}`);
    if (s.condition) lines.push(`Condition: ${s.condition}`);
    if (s.included.length) lines.push(`Included: ${s.included.join(", ")}`);
    lines.push(`Receipt: ${s.receipt}`);
    if (s.questions.length) lines.push(`Open questions: ${s.questions.join(" / ")}`);
  }
  return lines.join("\n");
}

/** The hits of the latest search, as small cards – with the agent's reading once it is done. */
export function Listings() {
  const listings = useQuery(api.dashboard.listings);
  if (!listings || listings.length === 0) {
    return (
      <div className="grid flex-1 place-items-center p-6 text-center">
        <div>
          <p className="text-lg font-bold text-ink/70">Negotiations</p>
          <p className="mt-1 text-sm text-muted">Listings show up here once the agent starts searching.</p>
        </div>
      </div>
    );
  }
  return (
    <div className="grid min-h-0 flex-1 auto-rows-min grid-cols-[repeat(auto-fill,minmax(230px,1fr))] gap-3 overflow-y-auto p-4">
      {listings.map((l) => {
        const s = l.steckbrief;
        const flaws = (s?.flaws ?? []).filter((f) => !/cosmetic only|nur optisch/i.test(f));
        return (
          <a
            key={l._id}
            href={l.url}
            target="_blank"
            rel="noreferrer"
            className={`flex gap-3 rounded-xl border p-2.5 transition-colors hover:border-brand ${
              l.checked === "pending" ? "border-brand/40 bg-brand-soft/40" : "border-line"
            } ${l.skip ? "opacity-55" : ""}`}
            title={details(l)}
          >
            {l.imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- willhaben thumbnail
              <img src={l.imageUrl} alt="" className="h-14 w-14 flex-none rounded-lg object-cover" />
            ) : (
              <div className="h-14 w-14 flex-none rounded-lg bg-canvas" />
            )}
            <div className="min-w-0 flex-1">
              <p className="line-clamp-2 text-sm font-semibold leading-snug">{l.title}</p>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                <span className="text-sm font-bold text-brand">{euro(l.price)}</span>
                {l.skip ? (
                  <span className="rounded-full bg-canvas px-1.5 py-0.5 text-[10px] font-bold text-muted">{l.skip}</span>
                ) : (
                  l.safetyLabel && (
                    <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ring-1 ${SAFETY_STYLE[l.safetyLabel]}`}>
                      {safetyText(l.safetyLabel)}
                    </span>
                  )
                )}
                {l.checked === "pending" && (
                  <span className="flex items-center gap-1 rounded-full bg-brand-soft px-1.5 py-0.5 text-[10px] font-bold text-brand">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-brand" />
                    reading …
                  </span>
                )}
                {l.checked === "done" && !l.skip && (
                  <span className="rounded-full bg-canvas px-1.5 py-0.5 text-[10px] font-bold text-muted">checked ✓</span>
                )}
              </div>
              {s && !l.skip ? (
                <p className="mt-0.5 truncate text-xs">
                  <span className="font-semibold text-ink/80">{s.variant}</span>
                  {flaws.length > 0 ? (
                    <span className="text-rose-600"> · {flaws.join(", ")}</span>
                  ) : s.included.length > 0 ? (
                    <span className="text-muted"> · {s.included.slice(0, 3).join(", ")}</span>
                  ) : null}
                </p>
              ) : (
                <p className="truncate text-xs text-muted">{l.location}</p>
              )}
            </div>
          </a>
        );
      })}
    </div>
  );
}

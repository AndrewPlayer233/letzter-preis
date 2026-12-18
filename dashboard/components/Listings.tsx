"use client";

import { useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";

const euro = (n: number | null) => (n === null ? "Preis auf Anfrage" : `${n.toLocaleString("de-AT")} €`);

/** The hits of the latest search, as small cards. */
export function Listings() {
  const listings = useQuery(api.dashboard.listings);
  if (!listings || listings.length === 0) {
    return (
      <div className="grid flex-1 place-items-center p-6 text-center">
        <div>
          <p className="text-lg font-bold text-ink/70">Verhandlungen</p>
          <p className="mt-1 text-sm text-muted">Sobald der Agent sucht, erscheinen hier die Inserate.</p>
        </div>
      </div>
    );
  }
  return (
    <div className="grid min-h-0 flex-1 auto-rows-min grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3 overflow-y-auto p-4">
      {listings.map((l) => (
        <a
          key={l._id}
          href={l.url}
          target="_blank"
          rel="noreferrer"
          className="flex gap-3 rounded-xl border border-line p-2.5 transition-colors hover:border-brand"
        >
          {l.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- willhaben thumbnail
            <img src={l.imageUrl} alt="" className="h-14 w-14 flex-none rounded-lg object-cover" />
          ) : (
            <div className="h-14 w-14 flex-none rounded-lg bg-canvas" />
          )}
          <div className="min-w-0">
            <p className="line-clamp-2 text-sm font-semibold leading-snug">{l.title}</p>
            <p className="mt-0.5 text-sm font-bold text-brand">{euro(l.price)}</p>
            <p className="truncate text-xs text-muted">{l.location}</p>
          </div>
        </a>
      ))}
    </div>
  );
}

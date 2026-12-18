"use client";

import "leaflet/dist/leaflet.css";
import { useQuery } from "convex/react";
import type { LayerGroup, Map as LeafletMap } from "leaflet";
import { useEffect, useRef, useState } from "react";
import { api } from "@/convex/_generated/api";
import { spreadPoints } from "@/lib/geo";

type Leaflet = typeof import("leaflet");

const AUSTRIA: [number, number] = [47.6, 13.4];
// A light, quiet base map that needs no account or key (CARTO "Positron" on OpenStreetMap data).
const TILES = "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png";
const ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>';

const BRAND = "#4f46e5";

const euro = (n: number | null) => (n === null ? "Preis auf Anfrage" : `${n.toLocaleString("de-AT")} €`);

/** Text-only content for tooltips and popups: listing titles are never treated as HTML. */
function card(title: string, price: number | null, location: string, url?: string): HTMLElement {
  const root = document.createElement("div");
  root.className = "lp-map-card";
  const t = document.createElement("p");
  t.className = "lp-map-title";
  t.textContent = title;
  const p = document.createElement("p");
  p.className = "lp-map-price";
  p.textContent = euro(price);
  const l = document.createElement("p");
  l.className = "lp-map-place";
  l.textContent = location;
  root.append(t, p, l);
  if (url) {
    const a = document.createElement("a");
    a.href = url;
    a.target = "_blank";
    a.rel = "noreferrer";
    a.textContent = "Inserat öffnen ↗";
    a.className = "lp-map-link";
    root.append(a);
  }
  return root;
}

/** Map of the latest search: one dot per listing, zoomed to the hits. */
export function MapView() {
  const listings = useQuery(api.dashboard.listings);
  const box = useRef<HTMLDivElement>(null);
  const leaflet = useRef<Leaflet | null>(null);
  const map = useRef<LeafletMap | null>(null);
  const layer = useRef<LayerGroup | null>(null);
  const fittedFor = useRef("");
  const [ready, setReady] = useState(false);

  // Create the map once (Leaflet needs the browser, so it is loaded here, not on import).
  useEffect(() => {
    let cancelled = false;
    let observer: ResizeObserver | undefined;
    void (async () => {
      const L = await import("leaflet");
      const el = box.current;
      if (cancelled || !el || map.current) return;
      const m = L.map(el, { zoomControl: false, attributionControl: true, worldCopyJump: false }).setView(AUSTRIA, 7);
      m.attributionControl.setPrefix(false);
      L.control.zoom({ position: "topright" }).addTo(m);
      L.tileLayer(TILES, { subdomains: "abcd", maxZoom: 19, attribution: ATTRIBUTION }).addTo(m);
      leaflet.current = L;
      map.current = m;
      layer.current = L.layerGroup().addTo(m);
      // The panel can be dragged bigger or smaller – the map has to know.
      observer = new ResizeObserver(() => m.invalidateSize());
      observer.observe(el);
      setReady(true);
    })();
    return () => {
      cancelled = true;
      observer?.disconnect();
      map.current?.remove();
      map.current = null;
      layer.current = null;
      fittedFor.current = "";
    };
  }, []);

  // Draw the listings whenever they change; zoom to them only when a new set arrives.
  useEffect(() => {
    const L = leaflet.current;
    const m = map.current;
    const group = layer.current;
    if (!ready || !L || !m || !group) return;
    group.clearLayers();
    const rows = listings ?? [];
    const byId = new Map(rows.map((l) => [l._id as string, l]));
    const points = spreadPoints(rows.map((l) => ({ id: l._id as string, lat: l.lat, lng: l.lng })));
    for (const p of points) {
      const l = byId.get(p.id);
      if (!l) continue;
      const marker = L.circleMarker([p.lat, p.lng], {
        radius: 7,
        color: "#ffffff",
        weight: 2,
        fillColor: BRAND,
        fillOpacity: 0.9,
      });
      marker.bindTooltip(card(l.title, l.price, l.location), { direction: "top", offset: [0, -6], className: "lp-map-tip" });
      marker.bindPopup(card(l.title, l.price, l.location, l.url), { closeButton: false, className: "lp-map-pop" });
      marker.on("mouseover", () => marker.setStyle({ radius: 10 }));
      marker.on("mouseout", () => marker.setStyle({ radius: 7 }));
      group.addLayer(marker);
    }
    const key = points.map((p) => p.id).join(",");
    if (points.length > 0 && key !== fittedFor.current) {
      fittedFor.current = key;
      const bounds = L.latLngBounds(points.map((p) => [p.lat, p.lng] as [number, number]));
      m.fitBounds(bounds, { padding: [32, 32], maxZoom: 12 });
    }
    if (points.length === 0) fittedFor.current = "";
  }, [ready, listings]);

  const count = listings?.filter((l) => l.lat !== null && l.lng !== null).length ?? 0;

  return (
    <div className="relative isolate min-h-0 flex-1 overflow-hidden rounded-b-2xl bg-canvas">
      <div ref={box} className="absolute inset-0" />
      <p className="pointer-events-none absolute left-3 top-3 z-[500] rounded-lg bg-white/90 px-2.5 py-1 text-xs font-semibold text-ink shadow-sm">
        {count > 0 ? `${count} Inserate auf der Karte` : "Noch keine Inserate – sag im Chat, was du suchst."}
      </p>
    </div>
  );
}

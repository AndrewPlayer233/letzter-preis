"use client";

import "maplibre-gl/dist/maplibre-gl.css";
import { useQuery } from "convex/react";
import type { GeoJSONSource, Map as MapLibreMap, Popup } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { api } from "@/convex/_generated/api";
import { euro } from "@/lib/display";
import { spreadPoints } from "@/lib/geo";

type MapLibre = typeof import("maplibre-gl");

// Worldwide vector map, free and without a key (OpenFreeMap, OpenStreetMap data),
// re-coloured below so it looks like the rest of the dashboard.
const STYLE = "https://tiles.openfreemap.org/styles/positron";
const START: [number, number] = [13.4, 47.6]; // Austria in the middle, the neighbours around it
const START_ZOOM = 4.6;

const BRAND = "#4f46e5";
const PALETTE = {
  land: "#f5f6fa",
  water: "#dbe1f4",
  green: "#eceff6",
  built: "#eef0f6",
  building: "#e5e8f1",
  border: "#c3c8dd",
  casing: "#e1e5ee",
  rail: "#d5d9e4",
  label: "#7b8499",
  place: "#334155",
};

/** Paints the map in the dashboard's colours (indigo-grey water, slate text). */
function tint(map: MapLibreMap) {
  const paint = (id: string, prop: Parameters<MapLibreMap["setPaintProperty"]>[1], value: string | number) => {
    try {
      map.setPaintProperty(id, prop, value);
    } catch {
      // a layer without that property – leave it as it is
    }
  };
  for (const layer of map.getStyle().layers ?? []) {
    const { id, type } = layer;
    if (type === "background") paint(id, "background-color", PALETTE.land);
    else if (id === "water") paint(id, "fill-color", PALETTE.water);
    else if (id.startsWith("waterway")) paint(id, "line-color", PALETTE.water);
    else if (id === "park" || id.startsWith("landcover")) paint(id, "fill-color", PALETTE.green);
    else if (id === "landuse_residential") paint(id, "fill-color", PALETTE.built);
    else if (id === "building") paint(id, "fill-color", PALETTE.building);
    else if (id.startsWith("boundary")) paint(id, "line-color", PALETTE.border);
    else if (type === "line" && id.includes("casing")) paint(id, "line-color", PALETTE.casing);
    else if (type === "line" && id.startsWith("railway")) paint(id, "line-color", PALETTE.rail);
    else if (type === "symbol") {
      const place = id.startsWith("label_city") || id.startsWith("label_country") || id === "label_state";
      paint(id, "text-color", place ? PALETTE.place : PALETTE.label);
      paint(id, "text-halo-color", "#ffffff");
      paint(id, "text-halo-width", 1.2);
    }
  }
}


/** Text-only popup content: listing titles from willhaben are never treated as HTML. */
function card(title: string, price: number | null, location: string, url?: string): HTMLElement {
  const root = document.createElement("div");
  root.className = "lp-map-card";
  const add = (tag: string, cls: string, text: string) => {
    const el = document.createElement(tag);
    el.className = cls;
    el.textContent = text;
    root.append(el);
    return el;
  };
  add("p", "lp-map-title", title);
  add("p", "lp-map-price", euro(price));
  add("p", "lp-map-place", location);
  if (url) {
    const a = add("a", "lp-map-link", "Open listing ↗") as HTMLAnchorElement;
    a.href = url;
    a.target = "_blank";
    a.rel = "noreferrer";
  }
  return root;
}

type Props = { title: string; price: number | null; location: string; url: string };

/** Map of the latest search: one indigo dot per listing, zoomed to the hits. */
export function MapView() {
  const listings = useQuery(api.dashboard.listings);
  const box = useRef<HTMLDivElement>(null);
  const lib = useRef<MapLibre | null>(null);
  const map = useRef<MapLibreMap | null>(null);
  const fittedFor = useRef("");
  const [ready, setReady] = useState(false);

  // Create the map once (MapLibre needs the browser, so it is loaded here, not on import).
  useEffect(() => {
    let cancelled = false;
    let observer: ResizeObserver | undefined;
    let hoverPopup: Popup | undefined;
    void (async () => {
      const maplibre = await import("maplibre-gl");
      const el = box.current;
      if (cancelled || !el || map.current) return;
      maplibre.setWorkerUrl("/maplibre-gl-worker.mjs"); // copied there by scripts/copy-map-worker.mjs
      const m = new maplibre.Map({
        container: el,
        style: STYLE,
        center: START,
        zoom: START_ZOOM,
        attributionControl: { compact: true },
        dragRotate: false,
        pitchWithRotate: false,
      });
      m.touchZoomRotate.disableRotation();
      m.addControl(new maplibre.NavigationControl({ showCompass: false }), "top-right");
      lib.current = maplibre;
      map.current = m;
      // The panel can be dragged bigger or smaller – the map has to follow.
      observer = new ResizeObserver(() => m.resize());
      observer.observe(el);

      m.on("load", () => {
        if (cancelled) return;
        tint(m);
        m.addSource("listings", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
          promoteId: "id",
        });
        m.addLayer({
          id: "listings",
          type: "circle",
          source: "listings",
          paint: {
            // sorted-out listings stay on the map, but grey
            "circle-color": ["case", ["get", "skipped"], "#cbd5e1", BRAND],
            "circle-radius": ["case", ["boolean", ["feature-state", "hover"], false], 9, 6.5],
            "circle-stroke-color": "#ffffff",
            "circle-stroke-width": 2,
            "circle-opacity": 0.92,
          },
        });

        let hovered: string | number | undefined;
        hoverPopup = new maplibre.Popup({ closeButton: false, closeOnClick: false, offset: 12, className: "lp-map-pop" });
        m.on("mousemove", "listings", (e) => {
          const f = e.features?.[0];
          if (!f || f.geometry.type !== "Point") return;
          if (hovered !== undefined && hovered !== f.id) m.setFeatureState({ source: "listings", id: hovered }, { hover: false });
          hovered = f.id;
          if (hovered !== undefined) m.setFeatureState({ source: "listings", id: hovered }, { hover: true });
          m.getCanvas().style.cursor = "pointer";
          const p = f.properties as Props;
          hoverPopup
            ?.setLngLat(f.geometry.coordinates as [number, number])
            .setDOMContent(card(p.title, p.price ?? null, p.location))
            .addTo(m);
        });
        m.on("mouseleave", "listings", () => {
          if (hovered !== undefined) m.setFeatureState({ source: "listings", id: hovered }, { hover: false });
          hovered = undefined;
          m.getCanvas().style.cursor = "";
          hoverPopup?.remove();
        });
        m.on("click", "listings", (e) => {
          const f = e.features?.[0];
          if (!f || f.geometry.type !== "Point") return;
          hoverPopup?.remove();
          const p = f.properties as Props;
          new maplibre.Popup({ closeButton: false, offset: 12, className: "lp-map-pop" })
            .setLngLat(f.geometry.coordinates as [number, number])
            .setDOMContent(card(p.title, p.price ?? null, p.location, p.url))
            .addTo(m);
        });
        setReady(true);
      });
    })();
    return () => {
      cancelled = true;
      observer?.disconnect();
      hoverPopup?.remove();
      map.current?.remove();
      map.current = null;
      fittedFor.current = "";
    };
  }, []);

  // Draw the listings whenever they change; zoom to them only when a new set arrives.
  useEffect(() => {
    const maplibre = lib.current;
    const m = map.current;
    if (!ready || !maplibre || !m) return;
    const rows = listings ?? [];
    const byId = new Map(rows.map((l) => [l._id as string, l]));
    const points = spreadPoints(rows.map((l) => ({ id: l._id as string, lat: l.lat, lng: l.lng })));
    const features = points.flatMap((p) => {
      const l = byId.get(p.id);
      if (!l) return [];
      return [
        {
          type: "Feature" as const,
          geometry: { type: "Point" as const, coordinates: [p.lng, p.lat] },
          properties: { id: p.id, title: l.title, price: l.price, location: l.location, url: l.url, skipped: Boolean(l.skip) },
        },
      ];
    });
    (m.getSource("listings") as GeoJSONSource | undefined)?.setData({ type: "FeatureCollection", features });

    const key = points.map((p) => p.id).join(",");
    if (points.length > 0 && key !== fittedFor.current) {
      fittedFor.current = key;
      const bounds = new maplibre.LngLatBounds();
      for (const p of points) bounds.extend([p.lng, p.lat]);
      m.fitBounds(bounds, { padding: 48, maxZoom: 11, duration: 700 });
    }
    if (points.length === 0 && fittedFor.current) {
      fittedFor.current = "";
      m.easeTo({ center: START, zoom: START_ZOOM, duration: 700 });
    }
  }, [ready, listings]);

  const count = listings?.filter((l) => l.lat !== null && l.lng !== null).length ?? 0;

  return (
    <div className="relative isolate min-h-0 flex-1 overflow-hidden rounded-b-2xl bg-canvas">
      {/* Inline position: MapLibre's own CSS sets the container to position: relative. */}
      <div ref={box} style={{ position: "absolute", inset: 0 }} />
      <p className="pointer-events-none absolute left-3 top-3 z-10 rounded-lg border border-line bg-white/95 px-2.5 py-1 text-xs font-semibold text-ink shadow-sm">
        {count > 0 ? `${count} listings on the map` : "No listings yet – tell the chat what you're looking for."}
      </p>
    </div>
  );
}

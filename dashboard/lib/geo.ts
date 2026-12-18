// willhaben gives one coordinate per district or village, so many listings share a spot.
// Fanning them out a little keeps every marker visible and clickable.

export type Located = { id: string; lat: number | null; lng: number | null };
export type Point = { id: string; lat: number; lng: number };

const GOLDEN_ANGLE = 2.39996; // radians – spreads points evenly around a centre
const STEP = 0.0012; // about 130 m per ring

export function spreadPoints(items: readonly Located[]): Point[] {
  const seen = new Map<string, number>();
  const points: Point[] = [];
  for (const item of items) {
    if (item.lat === null || item.lng === null || !Number.isFinite(item.lat) || !Number.isFinite(item.lng)) continue;
    const key = `${item.lat.toFixed(4)},${item.lng.toFixed(4)}`;
    const n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    if (n === 0) {
      points.push({ id: item.id, lat: item.lat, lng: item.lng });
      continue;
    }
    const radius = STEP * Math.sqrt(n);
    const angle = n * GOLDEN_ANGLE;
    points.push({
      id: item.id,
      lat: item.lat + radius * Math.sin(angle),
      // degrees of longitude are shorter than latitude in Austria (~cos 47°)
      lng: item.lng + (radius * Math.cos(angle)) / Math.cos((item.lat * Math.PI) / 180),
    });
  }
  return points;
}

// MapLibre runs its tile decoding in a web worker; the bundler does not ship that file,
// so it is copied next to the page and handed to MapLibre with setWorkerUrl().
import { copyFileSync, mkdirSync } from "node:fs";
mkdirSync("public", { recursive: true });
copyFileSync("node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs", "public/maplibre-gl-worker.mjs");
console.log("copied maplibre-gl-worker.mjs to public/");

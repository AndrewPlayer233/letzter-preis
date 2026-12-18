import { readFileSync, existsSync } from "node:fs";
import { resolveVariant } from "./listing.ts";
import { runNegotiations, type UserChannel } from "./loop.ts";
import { createXaiModel, resolveModelName } from "./model.ts";
import { formatSimulation } from "./report.ts";
import { SIM_BUDGET_CENTS, SIM_CAST, simListing } from "./scenario.ts";
import { createSeller } from "./seller.ts";

loadEnvFile();

const variant = resolveVariant(simListing("check").title, null, Date.now());
if (variant.type !== "ready") {
  throw new Error(`Sim listing should already name the variant, got ${variant.type}`);
}

const apiKey = process.env.XAI_API_KEY?.trim();
if (!apiKey) {
  console.error("Missing XAI_API_KEY. Copy .env.example to .env and set the key there.");
  process.exit(1);
}

const modelName = resolveModelName(process.env);
const model = createXaiModel({ apiKey, model: modelName });
const listings = SIM_CAST.map((seller) => simListing(seller.id));
const sellers = SIM_CAST.map((seller) =>
  createSeller({
    secret: {
      persona: seller.persona,
      secretMinCents: seller.secretMinCents,
      hiddenDefect: seller.hiddenDefect,
    },
    askingCents: listings[0].priceCents,
    model,
  }),
);

const notes: string[] = [];
const user: UserChannel = {
  async ask() {
    return "Slim passt. Bitte weiter verhandeln.";
  },
};

console.log(`Model: ${modelName}`);
const results = await runNegotiations({
  listings,
  sellers,
  budgetCents: SIM_BUDGET_CENTS,
  targetCents: null,
  buyerModel: model,
  user,
  notes,
});

console.log(
  formatSimulation({
    title: listings[0].title,
    askingCents: listings[0].priceCents,
    runs: SIM_CAST.map((seller, index) => ({ label: seller.label, result: results[index] })),
  }),
);

function loadEnvFile() {
  const path = ".env";
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith("\"") && value.endsWith("\"")) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = value;
  }
}

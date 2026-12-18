# Letzter Preis? — the AI agent that haggles for you on willhaben

**Input:** what you want and your price. **Output:** a finished deal.

An autonomous buyer agent for [willhaben.at](https://www.willhaben.at) (Austria's biggest classifieds site): it searches in a real browser, reads every listing, spots scams, ranks the safest offers and **negotiates with several sellers at once** — politely, with real arguments, and never above your budget.

**Live dashboard:** https://letzter-preis.netlify.app · **Brain:** Grok 4.7 (xAI) · Built in one day at the **Grok Build Hackathon Vienna**, December 18, 2026.

---

## 🎮 The live demo: the whole room plays the sellers

This demo does not just show the agent — **the audience becomes its counterparty.**

1. On stage I type: *"PS5 for 550 €"*.
2. The agent searches willhaben live (everyone watches its browser on the big screen), reads the listings with Grok and sorts out scams and accessories.
3. **A QR code appears.** Everyone in the room scans it and becomes the seller of one **real listing** from that search — with its real photo and asking price.
4. The agent negotiates with **everyone at the same time**, live on the projector and on each phone.
5. Your goal: **sell as high as possible.** A live leaderboard ranks everyone by the share of the asking price they squeezed out of the agent. Try to trick it with "pay in advance" — it catches the scam and walks away.

Up to 50 players, one try per phone, unique names, the same rules for everyone. No app, no login — just a phone camera.

Why this matters: a negotiation agent is hard to judge from a scripted video. Here it faces dozens of real, unpredictable humans at once — **if it holds its line, keeps its budget secret and still closes deals, you see it live.**

---

## What the agent does

```
"PS5 for 550 €, ideally with a controller"
   │  Grok separates main item, wishes and budget
   ▼
Search willhaben in a real Chrome  ──►  live picture in the dashboard
   ▼
Read each listing page  ──►  Grok fact sheet: variant, condition, flaws, receipt
   ▼
Safety rating (PayLivery, account age, price far below market, photos, many ads …)
   ▼
Map + ranking (by price or by safety), scams and accessories filtered out
   ▼
Negotiate with up to 5 sellers in parallel  ──►  deal
```

### The negotiation brain

Research-based tactics (Chris Voss / Ackerman model, Harvard PON, classifieds practice), implemented as rules in code (`src/policy.ts`, `src/tactics.ts`):

- **Room to move:** never opens at its own limit; concedes in **shrinking steps** so the seller feels the limit.
- **Never negotiates against itself:** if the seller does not move, it holds once and asks an open question (*"How can we get together on this?"*), then makes a small step only in exchange for one.
- **Real arguments:** flaws and a missing receipt from the seller's *own* description, the market price of comparable listings, a real cheaper competitor — never invented.
- Labels, "no"-oriented questions, a clear **final offer**, and a polite exit that leaves the door open.

### Hard rules, enforced in code — not just in a prompt

- Never offers more than **budget − 3 %**; the budget is **never revealed**: every message is checked, retried once, and replaced by a fixed safe sentence if needed.
- Payment only at the handover or via PayLivery (buyer protection), never in advance. **Scam signals** (prepayment, links, WhatsApp) end the negotiation at once.
- Says in its first message that an **AI assistant** is writing. Never promises a pickup on your behalf.
- Personal data in listings is redacted; the agent's Chrome runs behind a **network lock** (only willhaben, read-only).

## Three modes

| Mode | Who plays the sellers | Use |
|---|---|---|
| **AI sellers** | Grok plays the sellers of the real listings (friendly, stubborn, scammer — each with a hidden minimum price) | safe default, full demo |
| **Live game** | the audience, via QR code | the stage demo above |
| **Real** | real people on willhaben, through your own logged-in account | *"Only use this feature if you really want to buy something!!!"* — explicit confirmation, Stop button, one network-unlocked send at a time |

## Usefulness & impact

Buying used saves money and resources, but classifieds are tiring and risky: scrolling dozens of listings, guessing a fair price, haggling, and dodging prepayment scams. The idea came from a friend who bought a used PS5 on willhaben for 380 €. This agent does exactly that kind of work — reading, comparing, spotting scams and haggling politely in parallel — and hands you the deal.

## How Grok and Grok Build are used

- **Grok 4.7 is the runtime brain everywhere:** understanding the chat request, reading every listing into a fact sheet, wording each negotiation message, playing the AI sellers, and reading seller replies in real mode. The xAI key lives only in the Convex backend.
- **Grok Build created this repository and wrote the negotiation core:** listing evaluation, the buyer policy, the negotiation loop, the message guard (budget-leak check, retry, fallback), the seller simulation, scam and defect signals, PII redaction, money rules — and their test suite (`src/core.test.ts`). The willhaben integration, the dashboard, the live game, the real mode and the research-based tactics were built on top of that core during the day with an AI coding assistant (Claude Code); the commits say so.

## Architecture

```mermaid
flowchart LR
  You["Presenter: 'PS5 for 550 €'"] --> Dash["Dashboard · Next.js on Netlify"]
  Phones["Audience phones /spielen"] <--> Convex[("Convex · realtime DB + functions")]
  Dash <--> Convex
  Convex <--> Grok["Grok 4.7 · xAI API"]
  Agent["Agent · Node + Playwright on the laptop"] <--> Convex
  Agent --> Willhaben["willhaben.at in a locked Chrome"]
```

- `dashboard/` — Next.js 16 (static export) + Convex: chat, map (MapLibre / OpenFreeMap), live browser view, ranking, negotiation tiles, the phone game page, presenter key for every steering action.
- `src/` — the agent: `browser/` (Chrome with network lock, frame stream, sending in real mode), `willhaben/` (search and listing parsing), `check.ts` (Grok fact sheet), `rating.ts`, the negotiation engine (`policy.ts`, `tactics.ts`, `loop.ts`, `phrase.ts`, `seller.ts`) and `worker/` (the job runner).

## Tests

```bash
npm test                                   # agent: type check + 100+ tests (policy, tactics, sellers, replies, search, rating, browser lock)
cd dashboard && node --test tests/*.test.ts  # dashboard: masking, ranking, map spreading
```

## Run it

```bash
# Dashboard (already live at https://letzter-preis.netlify.app)
cd dashboard && npm install && npx convex dev     # needs XAI_API_KEY, AGENT_SECRET, PRESENTER_KEY in the Convex env
npm run dev

# Agent (on the presenter's laptop)
npm install && npm run agent                       # .env: CONVEX_URL, AGENT_SECRET, PRESENTER_KEY (see .env.example)
```

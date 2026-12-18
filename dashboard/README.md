# Letzter Preis? — dashboard

Next.js 16 (static export, hosted on Netlify) + Convex (realtime database, functions and the Grok 4.7 calls).

- `/` — the presenter dashboard: chat with the agent, map, live browser view, ranking, negotiations, mode switch (AI sellers · Live game · Real).
- `/spielen` — the phone page of the live game: scan the QR code, become the seller of a real listing, haggle with the agent.

```bash
npm install
npx convex dev   # Convex env: XAI_API_KEY, AGENT_SECRET, PRESENTER_KEY
npm run dev
node --test tests/*.test.ts
```

Every steering action (chat, mode switch, reset, real-mode send/stop) needs the presenter key; everyone else is a viewer. See the main [README](../README.md).

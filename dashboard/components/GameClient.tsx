"use client";

import { useMutation, useQuery } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { euro } from "@/lib/display";

type Session = { id: Id<"negotiations">; token: string };
const KEY = "lp-player";
const DEVICE = "lp-device";

/** A random id this phone keeps: one game per phone and round. */
function deviceId(): string {
  let id = window.localStorage.getItem(DEVICE);
  if (!id) {
    id = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
    window.localStorage.setItem(DEVICE, id);
  }
  return id;
}

function loadSession(): Session | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

/** The phone page of the live game: join, get a role card, negotiate against the agent. */
export function GameClient() {
  const [session, setSession] = useState<Session | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    setSession(loadSession());
    setLoaded(true);
  }, []);
  const save = (s: Session | null) => {
    if (s) window.localStorage.setItem(KEY, JSON.stringify(s));
    else window.localStorage.removeItem(KEY);
    setSession(s);
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col bg-canvas">
      <header className="flex items-center justify-between border-b border-line bg-white px-4 py-3">
        <h1 className="text-lg font-extrabold tracking-tight">
          Letzter Preis<span className="text-brand">?</span>
        </h1>
        <span className="rounded-full bg-brand-soft px-2.5 py-1 text-[11px] font-bold text-brand">Live game · Beat the AI</span>
      </header>
      {!loaded ? null : session ? <Play session={session} onLeave={() => save(null)} /> : <Join onJoined={save} />}
    </div>
  );
}

function Join({ onJoined }: { onJoined: (s: Session) => void }) {
  const state = useQuery(api.game.state);
  const join = useMutation(api.game.join);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (state === undefined) return <p className="p-6 text-center text-sm text-muted">Connecting …</p>;
  if (!state.open) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <span className="h-3 w-3 animate-pulse rounded-full bg-brand" />
        <p className="text-lg font-bold">Starting soon</p>
        <p className="text-sm text-muted">
          {state.mode !== "game"
            ? "The live game isn't on right now."
            : "The agent is looking for real listings on willhaben. This page updates by itself."}
        </p>
      </div>
    );
  }
  return (
    <form
      className="flex flex-1 flex-col gap-4 p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        const r = await join({ nickname: name, deviceId: deviceId() });
        setBusy(false);
        if (r.ok) onJoined({ id: r.negotiationId, token: r.token });
        else setError(r.reason);
      }}
    >
      <div className="rounded-2xl border border-line bg-white p-5">
        <p className="text-xl font-extrabold leading-tight">Become a seller!</p>
        <p className="mt-2 text-sm leading-relaxed text-ink/80">
          You get a real willhaben listing {state.product ? `(${state.product})` : ""} and sell it to the AI agent.
          It wants to buy as cheaply as possible. <b>Whoever gets the highest share of the asking price wins.</b> Everyone
          gets one try.
        </p>
        <p className="mt-2 text-xs text-muted">It&apos;s just a game: nobody really buys or sells anything.</p>
      </div>
      <label className="text-sm font-bold">
        Your player name
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={20}
          placeholder="e.g. Lisa"
          className="mt-1 w-full rounded-xl border border-line bg-white px-4 py-3 text-base outline-none focus:border-brand"
        />
      </label>
      {error && <p className="text-sm font-semibold text-rose-600">{error}</p>}
      <button disabled={busy || !name.trim()} className="rounded-xl bg-brand py-3.5 text-base font-extrabold text-white disabled:opacity-40">
        Join the game
      </button>
      {state.players > 0 && <p className="text-center text-xs text-muted">{state.players} already playing</p>}
    </form>
  );
}

function Play({ session, onLeave }: { session: Session; onLeave: () => void }) {
  const me = useQuery(api.game.mine, { negotiationId: session.id, token: session.token });
  const state = useQuery(api.game.state);
  const reply = useMutation(api.game.reply);
  const [text, setText] = useState("");
  const [price, setPrice] = useState("");
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [me?.lines.length, me?.yourTurn]);

  // The game was cleared (new round or another mode): back to the start.
  useEffect(() => {
    if (me === null) onLeave();
  }, [me, onLeave]);
  if (!me) return <p className="p-6 text-center text-sm text-muted">Loading your role …</p>;

  const finished = me.status === "deal" || me.status === "walked" || me.status === "scam" || me.status === "skipped";
  const percent = me.dealPrice && me.askingPrice ? Math.round((me.dealPrice / me.askingPrice) * 100) : null;

  const send = async (accept: boolean) => {
    // "1.200" / "1,200" / "1 200 €" are thousands, "99,50" is a decimal.
    const cleaned = price.replace(/[€\s]/g, "");
    const p = Number(/^\d{1,3}([.,]\d{3})+$/.test(cleaned) ? cleaned.replace(/[.,]/g, "") : cleaned.replace(",", "."));
    await reply({
      negotiationId: session.id,
      token: session.token,
      text,
      ...(accept ? { accept: true } : price.trim() && Number.isFinite(p) ? { price: p } : {}),
    });
    setText("");
    setPrice("");
  };

  return (
    <div className="flex flex-1 flex-col">
      <section className="m-3 rounded-2xl border border-line bg-white p-3">
        <div className="flex gap-3">
          {me.imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- willhaben thumbnail
            <img src={me.imageUrl} alt="" className="h-16 w-16 flex-none rounded-xl object-cover" />
          ) : (
            <div className="h-16 w-16 flex-none rounded-xl bg-canvas" />
          )}
          <div className="min-w-0">
            <p className="line-clamp-2 text-sm font-bold leading-snug">{me.title}</p>
            <p className="text-xs text-muted">{me.location}</p>
            <p className="mt-0.5 text-sm">
              Asking price: <b className="text-brand">{euro(me.askingPrice)}</b>
            </p>
          </div>
        </div>
        <p className="mt-2 rounded-xl bg-brand-soft px-3 py-2 text-xs leading-relaxed text-ink/80">🎯 {me.goal}</p>
      </section>

      <div className="flex-1 space-y-2 overflow-y-auto px-3 pb-3">
        {me.status === "waiting" && <p className="text-center text-sm text-muted">The buyer will message you in a moment …</p>}
        {me.lines.map((l, i) => (
          <div key={i} className={`flex ${l.role === "seller" ? "justify-end" : "justify-start"}`}>
            <p
              className={`max-w-[85%] whitespace-pre-wrap rounded-2xl px-3.5 py-2 text-[15px] leading-snug ${
                l.role === "seller" ? "rounded-br-md bg-brand text-white" : "rounded-bl-md bg-white ring-1 ring-line"
              }`}
            >
              {l.text}
            </p>
          </div>
        ))}
        {me.status === "running" && !me.yourTurn && (
          <p className="text-sm text-muted">
            <span className="mr-1 inline-block h-2 w-2 animate-pulse rounded-full bg-brand" />
            The buyer is typing …
          </p>
        )}
        <div ref={end} />
      </div>

      {finished ? (
        <section className="m-3 rounded-2xl border border-line bg-white p-4 text-center">
          {me.status === "deal" ? (
            <>
              <p className="text-2xl font-extrabold text-emerald-600">Deal: {euro(me.dealPrice)}</p>
              <p className="mt-1 text-sm">That&apos;s {percent} % of the asking price.</p>
            </>
          ) : me.status === "scam" ? (
            <p className="text-lg font-extrabold text-rose-600">Caught! The AI spotted the scam 😄</p>
          ) : (
            <p className="text-lg font-bold">The buyer walked away{me.walkReason ? `: ${me.walkReason}` : "."}</p>
          )}
          {state && state.leaderboard.length > 0 && (
            <ol className="mt-3 space-y-1 text-left text-sm">
              {state.leaderboard.slice(0, 5).map((p, i) => (
                <li key={i} className="flex justify-between rounded-lg bg-canvas px-3 py-1.5">
                  <span>
                    {i + 1}. {p.name}
                  </span>
                  <b>{p.percent !== null ? `${p.percent} %` : p.status === "scam" ? "Scam 😄" : "–"}</b>
                </li>
              ))}
            </ol>
          )}
          <p className="mt-3 text-xs text-muted">Thanks for playing! Everyone gets one try per round.</p>
        </section>
      ) : me.yourTurn ? (
        <form
          className="sticky bottom-0 space-y-2 border-t border-line bg-white p-3"
          onSubmit={(e) => {
            e.preventDefault();
            void send(false);
          }}
        >
          {me.lastOffer !== null && (
            <button
              type="button"
              onClick={() => void send(true)}
              className="w-full rounded-xl bg-emerald-600 py-3 text-base font-extrabold text-white"
            >
              Accept offer: {euro(me.lastOffer)}
            </button>
          )}
          <div className="flex gap-2">
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Your reply …"
              maxLength={400}
              className="min-w-0 flex-1 rounded-xl border border-line px-3 py-2.5 text-base outline-none focus:border-brand"
            />
            <input
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              inputMode="decimal"
              placeholder="€"
              className="w-20 rounded-xl border border-line px-3 py-2.5 text-base outline-none focus:border-brand"
              aria-label="Your counteroffer in euros"
            />
          </div>
          <button disabled={!text.trim() && !price.trim()} className="w-full rounded-xl bg-brand py-3 text-base font-bold text-white disabled:opacity-40">
            Send
          </button>
          <p className="text-center text-[11px] text-muted">Price in the € field = your counteroffer</p>
        </form>
      ) : null}
    </div>
  );
}

"use client";

import { useMutation, useQuery } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { euro } from "@/lib/display";

type Session = { id: Id<"negotiations">; token: string };
const KEY = "lp-player";
const PREVIOUS = "lp-player-previous";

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
    else {
      // Remember who we were, so "Nochmal spielen" may keep the same name.
      const old = loadSession();
      if (old) window.localStorage.setItem(PREVIOUS, old.token);
      window.localStorage.removeItem(KEY);
    }
    setSession(s);
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col bg-canvas">
      <header className="flex items-center justify-between border-b border-line bg-white px-4 py-3">
        <h1 className="text-lg font-extrabold tracking-tight">
          Letzter Preis<span className="text-brand">?</span>
        </h1>
        <span className="rounded-full bg-brand-soft px-2.5 py-1 text-[11px] font-bold text-brand">Live-Spiel · Schlag die KI</span>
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

  if (state === undefined) return <p className="p-6 text-center text-sm text-muted">Verbinde …</p>;
  if (!state.open) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
        <span className="h-3 w-3 animate-pulse rounded-full bg-brand" />
        <p className="text-lg font-bold">Gleich geht&apos;s los</p>
        <p className="text-sm text-muted">
          {state.mode !== "game"
            ? "Das Live-Spiel ist gerade nicht eingeschaltet."
            : "Der Agent sucht gerade echte Inserate auf willhaben. Diese Seite aktualisiert sich von selbst."}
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
        const previousToken = window.localStorage.getItem(PREVIOUS) ?? undefined;
        const r = await join({ nickname: name, ...(previousToken ? { previousToken } : {}) });
        setBusy(false);
        if (r.ok) onJoined({ id: r.negotiationId, token: r.token });
        else setError(r.reason);
      }}
    >
      <div className="rounded-2xl border border-line bg-white p-5">
        <p className="text-xl font-extrabold leading-tight">Werde Verkäufer!</p>
        <p className="mt-2 text-sm leading-relaxed text-ink/80">
          Du bekommst ein echtes willhaben-Inserat {state.product ? `(${state.product})` : ""} und einen geheimen Mindestpreis.
          Der KI-Agent will so günstig wie möglich kaufen. <b>Wer am meisten aus ihm herausholt, gewinnt.</b>
        </p>
        <p className="mt-2 text-xs text-muted">Es ist ein Spiel: niemand kauft oder verkauft wirklich.</p>
      </div>
      <label className="text-sm font-bold">
        Dein Spielname
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={20}
          placeholder="z. B. Lisa"
          className="mt-1 w-full rounded-xl border border-line bg-white px-4 py-3 text-base outline-none focus:border-brand"
        />
      </label>
      {error && <p className="text-sm font-semibold text-rose-600">{error}</p>}
      <button disabled={busy || !name.trim()} className="rounded-xl bg-brand py-3.5 text-base font-extrabold text-white disabled:opacity-40">
        Mitspielen
      </button>
      {state.players > 0 && <p className="text-center text-xs text-muted">{state.players} spielen schon mit</p>}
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
  if (!me) return <p className="p-6 text-center text-sm text-muted">Lade deine Rolle …</p>;

  const finished = me.status === "deal" || me.status === "walked" || me.status === "scam" || me.status === "skipped";
  const percent = me.dealPrice && me.askingPrice ? Math.round((me.dealPrice / me.askingPrice) * 100) : null;
  const belowFloor = me.dealPrice !== null && me.secretMin !== null && me.dealPrice < me.secretMin;

  const send = async (accept: boolean) => {
    const p = Number(price.replace(",", "."));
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
              Inserat: <b className="text-brand">{euro(me.askingPrice)}</b>
            </p>
          </div>
        </div>
        <div className="mt-2 rounded-xl bg-amber-50 px-3 py-2 text-sm ring-1 ring-amber-200">
          🤫 Dein geheimer Mindestpreis: <b>{euro(me.secretMin)}</b>
        </div>
        <p className="mt-2 text-xs leading-relaxed text-ink/80">{me.persona}</p>
      </section>

      <div className="flex-1 space-y-2 overflow-y-auto px-3 pb-3">
        {me.status === "waiting" && <p className="text-center text-sm text-muted">Gleich schreibt dir der Käufer …</p>}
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
            Der Käufer schreibt …
          </p>
        )}
        <div ref={end} />
      </div>

      {finished ? (
        <section className="m-3 rounded-2xl border border-line bg-white p-4 text-center">
          {me.status === "deal" ? (
            <>
              <p className="text-2xl font-extrabold text-emerald-600">Deal: {euro(me.dealPrice)}</p>
              <p className="mt-1 text-sm">
                {belowFloor ? "Unter deinem Mindestpreis – zählt leider nicht." : `Das sind ${percent} % vom Inseratspreis.`}
              </p>
            </>
          ) : me.status === "scam" ? (
            <p className="text-lg font-extrabold text-rose-600">Erwischt! Die KI hat den Scam erkannt 😄</p>
          ) : (
            <p className="text-lg font-bold">Der Käufer ist ausgestiegen{me.walkReason ? `: ${me.walkReason}` : "."}</p>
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
          <button onClick={onLeave} className="mt-3 rounded-xl bg-brand px-5 py-2.5 text-sm font-bold text-white">
            Nochmal spielen
          </button>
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
              Angebot annehmen: {euro(me.lastOffer)}
            </button>
          )}
          <div className="flex gap-2">
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Deine Antwort …"
              maxLength={400}
              className="min-w-0 flex-1 rounded-xl border border-line px-3 py-2.5 text-base outline-none focus:border-brand"
            />
            <input
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              inputMode="decimal"
              placeholder="€"
              className="w-20 rounded-xl border border-line px-3 py-2.5 text-base outline-none focus:border-brand"
              aria-label="Dein Gegenangebot in Euro"
            />
          </div>
          <button disabled={!text.trim() && !price.trim()} className="w-full rounded-xl bg-brand py-3 text-base font-bold text-white disabled:opacity-40">
            Senden
          </button>
          <p className="text-center text-[11px] text-muted">Preis ins €-Feld = dein Gegenangebot</p>
        </form>
      ) : null}
    </div>
  );
}

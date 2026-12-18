"use client";

import { useMutation, useQuery } from "convex/react";
import { useEffect, useRef, useState } from "react";
import { api } from "@/convex/_generated/api";
import { usePresenter } from "@/lib/presenter";
import { ConfirmDialog } from "./ConfirmDialog";

const EXAMPLES = ["I'm looking for a used PS5 in Vienna.", "What do you check in a listing?"];

export function Chat() {
  const messages = useQuery(api.chat.list);
  const send = useMutation(api.chat.send);
  const clear = useMutation(api.chat.clear);
  const answer = useMutation(api.dashboard.answerQuestion);
  const { key, isPresenter } = usePresenter();
  const mode = useQuery(api.dashboard.settings)?.mode;
  // Everyone can try the demo modes; only real mode is the presenter's.
  const canSteer = isPresenter || (mode !== undefined && mode !== "real");
  const [confirmClear, setConfirmClear] = useState(false);
  const [draft, setDraft] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  const busy = messages?.some((m) => m.pending) ?? false;

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  async function submit(text: string) {
    const clean = text.trim();
    if (!clean) return;
    if (!canSteer) return;
    const result = await send({ text: clean, key });
    if (result.ok) {
      setDraft("");
      setNotice(null);
    } else if (result.reason === "busy") {
      setNotice("One moment – Grok is still replying.");
    }
  }

  return (
    <section className="flex min-h-0 flex-1 flex-col rounded-2xl border border-line bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_rgba(15,23,42,0.06)]">
      <div className="flex items-center justify-between border-b border-line px-5 py-3">
        <h2 className="text-sm font-bold uppercase tracking-wide text-muted">Chat with the agent</h2>
        {canSteer && messages && messages.length > 0 && (
          <button
            onClick={() => setConfirmClear(true)}
            className="rounded-lg px-2 py-1 text-xs font-semibold text-muted hover:bg-canvas hover:text-ink"
          >
            Start over
          </button>
        )}
      </div>
      {confirmClear && (
        <ConfirmDialog
          title="Start over?"
          text="This clears the dashboard for everyone. Are you sure?"
          confirmLabel="Yes, clear it"
          onCancel={() => setConfirmClear(false)}
          onConfirm={() => {
            setConfirmClear(false);
            void clear({ key });
          }}
        />
      )}

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
        {messages === undefined && <p className="text-sm text-muted">Connecting …</p>}
        {messages?.length === 0 && (
          <div className="mt-6 space-y-3 text-center">
            <p className="text-base text-muted">Tell me what you&apos;re looking for – I&apos;ll handle the rest.</p>
            <div className={`flex flex-wrap justify-center gap-2 ${canSteer ? "" : "hidden"}`}>
              {EXAMPLES.map((e) => (
                <button
                  key={e}
                  onClick={() => submit(e)}
                  className="rounded-full border border-line px-3 py-1.5 text-sm hover:border-brand hover:text-brand"
                >
                  {e}
                </button>
              ))}
            </div>
          </div>
        )}
        {messages?.map((m) =>
          m.role === "user" ? (
            <div key={m._id} className="flex justify-end">
              <p className="max-w-[80%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-brand px-4 py-2.5 text-[15px] leading-relaxed text-white">
                {m.text}
              </p>
            </div>
          ) : (
            <div key={m._id} className="flex justify-start">
              {m.pending ? (
                <p className="flex items-center gap-2 rounded-2xl rounded-bl-md bg-canvas px-4 py-3 text-sm text-muted">
                  <span className="flex gap-1">
                    {[0, 150, 300].map((d) => (
                      <span
                        key={d}
                        className="thinking-dot h-1.5 w-1.5 rounded-full bg-brand"
                        style={{ animationDelay: `${d}ms` }}
                      />
                    ))}
                  </span>
                  thinking …
                </p>
              ) : m.question ? (
                <div className="max-w-[85%] rounded-2xl rounded-bl-md border border-amber-200 bg-amber-50 px-4 py-2.5">
                  <p className="whitespace-pre-wrap text-[15px] leading-relaxed">{m.text}</p>
                  {m.question.answer === null && !canSteer ? (
                    <p className="mt-1.5 text-xs font-semibold text-amber-700">Waiting for the presenter&apos;s answer …</p>
                  ) : m.question.answer === null ? (
                    <div className="mt-2 flex gap-2">
                      <button
                        onClick={() => answer({ questionId: m.question!.id, answer: "weiter", key })}
                        className="rounded-lg bg-brand px-3 py-1.5 text-xs font-bold text-white"
                      >
                        Keep negotiating
                      </button>
                      <button
                        onClick={() => answer({ questionId: m.question!.id, answer: "aussteigen", key })}
                        className="rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-bold text-ink"
                      >
                        Walk away
                      </button>
                    </div>
                  ) : (
                    <p className="mt-1.5 text-xs font-semibold text-amber-700">
                      Your answer: {m.question.answer === "weiter" ? "keep negotiating" : "walk away"}
                    </p>
                  )}
                </div>
              ) : (
                <p className="max-w-[80%] whitespace-pre-wrap rounded-2xl rounded-bl-md bg-canvas px-4 py-2.5 text-[15px] leading-relaxed">
                  {m.text}
                </p>
              )}
            </div>
          ),
        )}
        <div ref={bottom} />
      </div>

      {canSteer ? (
      <form
          onSubmit={(e) => {
            e.preventDefault();
            void submit(draft);
          }}
          className="border-t border-line p-3"
        >
          {notice && <p className="px-2 pb-2 text-xs font-medium text-amber-600">{notice}</p>}
          <div className="flex gap-2">
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="e.g. “I need a PS5, ideally with a controller”"
              maxLength={2000}
              className="flex-1 rounded-xl border border-line bg-canvas px-4 py-2.5 text-[15px] outline-none focus:border-brand focus:bg-white"
            />
            <button
              type="submit"
              disabled={busy || !draft.trim()}
              className="rounded-xl bg-brand px-5 py-2.5 text-sm font-bold text-white transition-opacity disabled:opacity-40"
            >
              Send
            </button>
          </div>
        </form>
      ) : (
        <p className="border-t border-line px-5 py-3 text-center text-xs font-semibold text-muted">
          👀 Viewer mode – only the presenter can steer.
        </p>
      )}
    </section>
  );
}

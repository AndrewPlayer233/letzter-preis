// Only the presenter may steer the demo (chat, modes, new start, answers, real-mode approvals).
// The key lives in the Convex environment (PRESENTER_KEY); without it, every steering call fails.

export function isPresenterKey(key: string | undefined | null): boolean {
  const expected = process.env.PRESENTER_KEY;
  return Boolean(expected && key && key === expected);
}

export function requirePresenter(key: string | undefined | null): void {
  if (!isPresenterKey(key)) throw new Error("Only the presenter can control the dashboard.");
}

/** The demo modes are open to everyone; real mode (the owner's willhaben account) needs the presenter key. */
export async function requirePresenterInRealMode(ctx: { db: { query: (t: "settings") => { first: () => Promise<{ mode: string } | null> } } }, key: string) {
  const row = await ctx.db.query("settings").first();
  if (row?.mode === "real") requirePresenter(key);
}

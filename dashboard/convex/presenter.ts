// Only the presenter may steer the demo (chat, modes, new start, answers, real-mode approvals).
// The key lives in the Convex environment (PRESENTER_KEY); without it, every steering call fails.

export function isPresenterKey(key: string | undefined | null): boolean {
  const expected = process.env.PRESENTER_KEY;
  return Boolean(expected && key && key === expected);
}

export function requirePresenter(key: string | undefined | null): void {
  if (!isPresenterKey(key)) throw new Error("Nur der Vorführer kann das Dashboard steuern.");
}

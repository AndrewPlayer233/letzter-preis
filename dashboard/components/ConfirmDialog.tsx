"use client";

/** A question inside the page (not window.confirm), e.g. before emptying the dashboard for everyone. */
export function ConfirmDialog({
  title,
  text,
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  title: string;
  text: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="fixed inset-0 z-[1000] grid place-items-center bg-ink/40 p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="w-full max-w-md rounded-2xl border border-line bg-white p-6 shadow-2xl">
        <h2 className="text-lg font-extrabold">{title}</h2>
        <p className="mt-2 text-sm leading-relaxed text-ink/80">{text}</p>
        <div className="mt-5 flex justify-end gap-2">
          <button onClick={onCancel} className="rounded-lg px-4 py-2 text-sm font-bold text-muted hover:bg-canvas">
            Abbrechen
          </button>
          <button onClick={onConfirm} autoFocus className="rounded-lg bg-brand px-4 py-2 text-sm font-bold text-white">
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

/** A dashboard card with a small heading; empty panels show a quiet placeholder. */
export function Panel({
  title,
  hint,
  className = "",
  children,
}: {
  title: string;
  hint?: string;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <section
      className={`flex min-h-0 flex-col rounded-2xl border border-line bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_rgba(15,23,42,0.06)] ${className}`}
    >
      <h2 className="border-b border-line px-5 py-3 text-sm font-bold uppercase tracking-wide text-muted">
        {title}
      </h2>
      {children ?? (
        <div className="grid flex-1 place-items-center p-6 text-center">
          <div>
            <p className="text-lg font-bold text-ink/70">{title}</p>
            {hint && <p className="mt-1 text-sm text-muted">{hint}</p>}
          </div>
        </div>
      )}
    </section>
  );
}

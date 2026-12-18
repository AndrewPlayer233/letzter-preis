import { Chat } from "@/components/Chat";

export default function Home() {
  return (
    <div className="flex h-screen flex-col">
      <header className="flex items-center justify-between border-b border-line bg-white px-6 py-3">
        <div className="flex items-baseline gap-3">
          <h1 className="text-xl font-extrabold tracking-tight">
            Letzter Preis<span className="text-brand">?</span>
          </h1>
          <span className="text-sm text-muted">sucht, prüft und verhandelt für dich auf willhaben</span>
        </div>
        <span className="rounded-full bg-brand-soft px-3 py-1 text-xs font-semibold text-brand">
          Gehirn: Grok 4.7
        </span>
      </header>
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col overflow-hidden p-4 sm:p-6">
        <Chat />
      </main>
    </div>
  );
}

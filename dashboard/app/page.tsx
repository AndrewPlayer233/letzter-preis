import { ModeSwitch, RealModeBanner } from "@/components/ModeSwitch";
import { Status } from "@/components/Status";
import { Workspace } from "@/components/Workspace";
import { PresenterProvider } from "@/lib/presenter";

export default function Home() {
  return (
    <PresenterProvider>
    <div className="flex h-screen flex-col">
      <header className="flex items-center justify-between border-b border-line bg-white px-6 py-3">
        <div className="flex items-baseline gap-3">
          <h1 className="text-xl font-extrabold tracking-tight">
            Letzter Preis<span className="text-brand">?</span>
          </h1>
          <Status />
        </div>
        <div className="flex items-center gap-3">
          <ModeSwitch />
          <span className="rounded-full bg-brand-soft px-3 py-1 text-xs font-semibold text-brand">Gehirn: Grok 4.7</span>
        </div>
      </header>
      <RealModeBanner />

      <Workspace />
    </div>
    </PresenterProvider>
  );
}

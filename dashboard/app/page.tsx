import { Chat } from "@/components/Chat";
import { ChromeView } from "@/components/ChromeView";
import { Listings } from "@/components/Listings";
import { Panel } from "@/components/Panel";
import { Status } from "@/components/Status";

export default function Home() {
  return (
    <div className="flex h-screen flex-col">
      <header className="flex items-center justify-between border-b border-line bg-white px-6 py-3">
        <div className="flex items-baseline gap-3">
          <h1 className="text-xl font-extrabold tracking-tight">
            Letzter Preis<span className="text-brand">?</span>
          </h1>
          <Status />
        </div>
        <span className="rounded-full bg-brand-soft px-3 py-1 text-xs font-semibold text-brand">
          Gehirn: Grok 4.7
        </span>
      </header>

      <main className="grid min-h-0 flex-1 grid-cols-[minmax(320px,400px)_1fr] gap-4 p-4">
        <Chat />

        <div className="grid min-h-0 grid-rows-[3fr_2fr] gap-4">
          <div className="grid min-h-0 grid-cols-[3fr_2fr_minmax(220px,1fr)] gap-4">
            <Panel title="Karte" hint="Gefundene Inserate rund um dich" />
            <Panel title="Chrome">
              <ChromeView />
            </Panel>
            <Panel title="Rangliste" hint="Beste Deals zuerst" />
          </div>
          <Panel title="Verhandlungen">
            <Listings />
          </Panel>
        </div>
      </main>
    </div>
  );
}

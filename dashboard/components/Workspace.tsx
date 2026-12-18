"use client";

import { useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { api } from "@/convex/_generated/api";
import { Group, Panel as Pane, Separator, useDefaultLayout } from "react-resizable-panels";
import { Chat } from "./Chat";
import { GamePanel } from "./GamePanel";
import { ChromeView } from "./ChromeView";
import { Negotiations } from "./Negotiations";
import { MapView } from "./MapView";
import { Panel } from "./Panel";
import { Ranking } from "./Ranking";

/** A drag handle between two panels; the line lights up on hover and while dragging. */
function Handle({ direction }: { direction: "row" | "column" }) {
  const row = direction === "row";
  return (
    <Separator
      className={`group relative flex flex-none items-center justify-center outline-none ${row ? "w-3 cursor-col-resize" : "h-3 cursor-row-resize"}`}
    >
      <span
        className={`rounded-full bg-line transition-colors group-hover:bg-brand group-data-[separator=active]:bg-brand group-focus-visible:bg-brand ${row ? "h-10 w-1" : "h-1 w-10"}`}
      />
    </Separator>
  );
}

// localStorage only exists in the browser, not while the static page is built.
const storage = {
  getItem: (key: string) => (typeof window === "undefined" ? null : window.localStorage.getItem(key)),
  setItem: (key: string, value: string) => {
    if (typeof window !== "undefined") window.localStorage.setItem(key, value);
  },
};

const PANE = { overflow: "hidden" } as const;

/** The dashboard: every panel can be resized by dragging the handles; sizes are remembered. */
export function Workspace() {
  const main = useDefaultLayout({ id: "lp-main", storage });
  const right = useDefaultLayout({ id: "lp-right", storage });
  const top = useDefaultLayout({ id: "lp-top", storage });

  const settings = useQuery(api.dashboard.settings);
  const game = settings?.mode === "game";

  // Built only in the browser: the pre-rendered page cannot know the saved sizes, and
  // React keeps a pre-rendered panel size forever – the panels would ignore dragging.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return <div className="min-h-0 flex-1" />;

  return (
    <Group orientation="horizontal" className="min-h-0 flex-1 p-4" {...main}>
      <Pane id="chat" defaultSize="27" minSize="16" className="flex flex-col" style={PANE}>
        <Chat />
      </Pane>
      <Handle direction="row" />
      <Pane id="right" minSize="30" className="flex flex-col" style={PANE}>
        <Group orientation="vertical" className="min-h-0 flex-1" {...right}>
          <Pane id="top" defaultSize="58" minSize="15" className="flex flex-col" style={PANE}>
            <Group orientation="horizontal" className="min-h-0 flex-1" {...top}>
              <Pane id="map" defaultSize="42" minSize="10" className="flex flex-col" style={PANE}>
                <Panel title="Karte" className="flex-1">
                  <MapView />
                </Panel>
              </Pane>
              <Handle direction="row" />
              <Pane id="chrome" defaultSize="38" minSize="10" className="flex flex-col" style={PANE}>
                <Panel title="Chrome" className="flex-1">
                  <ChromeView />
                </Panel>
              </Pane>
              <Handle direction="row" />
              <Pane id="ranking" defaultSize="20" minSize="8" className="flex flex-col" style={PANE}>
                {game ? (
                  <Panel title="Mitspielen" className="flex-1">
                    <GamePanel />
                  </Panel>
                ) : (
                  <Panel title="Rangliste" className="flex-1">
                    <Ranking />
                  </Panel>
                )}
              </Pane>
            </Group>
          </Pane>
          <Handle direction="column" />
          <Pane id="deals" minSize="12" className="flex flex-col" style={PANE}>
            <Panel title="Verhandlungen" className="flex-1">
              <Negotiations />
            </Panel>
          </Pane>
        </Group>
      </Pane>
    </Group>
  );
}

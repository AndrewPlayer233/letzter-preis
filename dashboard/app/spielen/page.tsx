import type { Metadata } from "next";
import { GameClient } from "@/components/GameClient";

export const metadata: Metadata = {
  title: "Letzter Preis? – Live-Spiel",
  description: "Werde Verkäufer und verhandle gegen den KI-Agenten.",
};

export default function PlayPage() {
  return <GameClient />;
}

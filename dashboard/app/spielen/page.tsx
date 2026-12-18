import type { Metadata } from "next";
import { GameClient } from "@/components/GameClient";

export const metadata: Metadata = {
  title: "Letzter Preis? – Live game",
  description: "Become a seller and negotiate against the AI agent.",
};

export default function PlayPage() {
  return <GameClient />;
}

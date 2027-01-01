import type { Metadata } from "next";
import "@/components/recap/recap-2026.css";
import { Recap2026View } from "@/components/recap/Recap2026View";

export const metadata: Metadata = {
  title: "Récap 2026 | Coinch'Eirb",
  description:
    "Bilan Coinch'Eirb 2026 : podiums, records, tournois et Stories des joueurs.",
};

export default function Recap2026Page() {
  return <Recap2026View />;
}

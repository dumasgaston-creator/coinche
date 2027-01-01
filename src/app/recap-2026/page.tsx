import type { Metadata } from "next";
import "@/components/recap/recap-2026.css";
import { Recap2026View } from "@/components/recap/Recap2026View";

export const metadata: Metadata = {
  title: "Récap 2026 | Coinch'Eirb",
  description:
    "Rétrospective complète Coinch'Eirb 2026 : podiums, records, tournois, rythme mensuel et bilan personnel exportable en Story 9:16.",
};

export default function Recap2026Page() {
  return <Recap2026View />;
}

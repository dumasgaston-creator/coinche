import type { Metadata } from "next";
import "@/components/badges/badges.css";
import { BadgesView } from "@/components/badges/BadgesView";

export const metadata: Metadata = {
  title: "Trophées & Badges | Coinch'Eirb",
  description:
    "Collection Trophées & Badges Coinch'Eirb : Creator, Own Creator, couronnes, Top 3 mois et année, max winstreak et ancienneté.",
};

export default function BadgesPage() {
  return <BadgesView />;
}

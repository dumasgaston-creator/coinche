import type { Metadata } from "next";
import { ChampionsStoryPreview } from "@/components/story/ChampionsStoryPreview";

export const metadata: Metadata = {
  title: "Test Story Champions | Coinch'Eirb",
  description:
    "Aperçu mobile de l'animation Story Champions Coinch'Eirb avec les derniers vainqueurs.",
  robots: {
    index: false,
    follow: false,
  },
};

export default function StoryTestPage() {
  return <ChampionsStoryPreview />;
}

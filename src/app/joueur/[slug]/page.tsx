import { PlayerProfileView } from "@/components/profile/PlayerProfileView";

export default async function PlayerProfilePage(props: {
  params: Promise<{ slug: string }>;
}) {
  const resolved = await props.params;
  return <PlayerProfileView rawSlug={resolved.slug} />;
}

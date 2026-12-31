import { describe, expect, it } from "vitest";
import {
  BUILTIN_PLAYER_ALIASES,
  findFuzzyMergeCandidates,
  resolveCanonicalPlayerName,
} from "@/lib/casual/player-aliases";
import {
  computeCombinedAnnualLeaderboard,
  computeEnseirbTeamLeaderboard,
  INITIAL_ELO_RATING,
  type CasualGameRecord,
} from "@/lib/casual/casual-store";
import { evaluatePlayerBadges } from "@/lib/badges/badges-engine";
import { createCleanCheckinTournamentState } from "@/lib/tournament/live-store-types";
import { SANTA_COINCHE_ARCHIVED_TOURNAMENT } from "@/lib/tournament/santa-coinche-archive";

function makeBarGame(
  id: string,
  teamA: [string, string],
  teamB: [string, string],
  scoreA: number,
  scoreB: number,
): CasualGameRecord {
  let winnerSide: "team_a" | "team_b" = "team_a";
  if (scoreB > scoreA) {
    winnerSide = "team_b";
  }
  return {
    id,
    createdAt: "2026-12-01T12:00:00.000Z",
    completedAt: "2026-12-01T12:30:00.000Z",
    locationLabel: "Au BAR",
    targetScore: 1000,
    teamA,
    teamB,
    scoreA,
    scoreB,
    deals: [],
    status: "completed",
    winnerSide,
  };
}

describe("Player aliases & fixed tournament tiers", () => {
  it("merges the 4 confirmed aliases across leaderboard, teams and badges", () => {
    expect(BUILTIN_PLAYER_ALIASES.lilian).toBe("Grizlilian");
    expect(BUILTIN_PLAYER_ALIASES.bigmamat).toBe("Big_mamat");
    expect(BUILTIN_PLAYER_ALIASES.tawa).toBe("Tawa33");
    expect(BUILTIN_PLAYER_ALIASES.kiekie).toBe("Kieran");
    expect(resolveCanonicalPlayerName("Lilian")).toBe("Grizlilian");
    expect(resolveCanonicalPlayerName("bigmamat")).toBe("Big_mamat");
    expect(resolveCanonicalPlayerName("tawa")).toBe("Tawa33");
    expect(resolveCanonicalPlayerName("Kiekie")).toBe("Kieran");

    const santaSnap = SANTA_COINCHE_ARCHIVED_TOURNAMENT.snapshotState;
    expect(santaSnap).toBeDefined();
    if (santaSnap === undefined) {
      return;
    }

    const games = [
      makeBarGame("g1", ["Grizlilian", "Big_mamat"], ["Kieran", "Tawa33"], 1000, 700),
      makeBarGame("g2", ["Grizlilian", "Kieran"], ["Big_mamat", "Tawa33"], 1000, 700),
      makeBarGame("g3", ["Grizlilian", "Tawa33"], ["Big_mamat", "Kieran"], 1000, 700),
    ];

    const indiv = computeCombinedAnnualLeaderboard(
      games,
      createCleanCheckinTournamentState(),
      [],
      [santaSnap],
    );

    const griz = indiv.find((p) => p.playerKey === "grizlilian");
    const lilianDup = indiv.find((p) => p.playerKey === "lilian");
    expect(griz).toBeDefined();
    expect(lilianDup).toBeUndefined();
    expect(griz?.tournamentPoints).toBe(145);

    const bigM = indiv.find((p) => p.playerKey === "big mamat");
    const bigMDup = indiv.find((p) => p.playerKey === "bigmamat");
    expect(bigM).toBeDefined();
    expect(bigMDup).toBeUndefined();
    expect(bigM?.tournamentPoints).toBe(40);

    const kieran = indiv.find((p) => p.playerKey === "kieran");
    const kiekieDup = indiv.find((p) => p.playerKey === "kiekie");
    expect(kieran).toBeDefined();
    expect(kiekieDup).toBeUndefined();
    expect(kieran?.tournamentPoints).toBe(40);

    const tawa = indiv.find((p) => p.playerKey === "tawa33");
    const tawaDup = indiv.find((p) => p.playerKey === "tawa");
    expect(tawa).toBeDefined();
    expect(tawaDup).toBeUndefined();
    expect(tawa?.tournamentPoints).toBe(-25);

    // Verification du classement duo : palier applique une seule fois
    const teams = computeEnseirbTeamLeaderboard(
      [],
      createCleanCheckinTournamentState(),
      [],
      [santaSnap],
    );
    const winningDuo = teams.find(
      (t) =>
        t.player1Name === "Grizlilian" && t.player2Name === "Marion",
    );
    expect(winningDuo).toBeDefined();
    expect(winningDuo?.teamPoints).toBe(INITIAL_ELO_RATING + 145);

    // Verification du badge couronne d'or pour Grizlilian (vainqueur Santa Coinche via Lilian)
    const badgeSnap = evaluatePlayerBadges({
      account: {
        id: "acc-griz",
        pseudo: "Grizlilian",
        firstName: "Lilian",
        schoolYear: "2026-2027",
      },
      casualGames: games,
      tournamentState: createCleanCheckinTournamentState(),
      archivedSnapshots: [santaSnap],
    });
    const goldCrown = badgeSnap.badges.find(
      (b) => b.definition.id === "crown-gold",
    );
    expect(goldCrown?.unlocked).toBe(true);
  });

  it("detects fuzzy near-matches and respects verified/dismissed keys", () => {
    const candidates = [
      { rawName: "Ghezouz", sourceLabel: "Santa Coinche", partnerName: "Kieran", gamesCount: 4 },
      { rawName: "Childe", sourceLabel: "Santa Coinche", partnerName: "PA", gamesCount: 5 },
      { rawName: "Zoe", sourceLabel: "Santa Coinche", partnerName: "Antoine", gamesCount: 2 },
    ];

    const hits = findFuzzyMergeCandidates({
      accountPseudo: "Ghezzouz",
      accountFirstName: "Max",
      candidates,
      verifiedKeySet: new Set(),
      dismissedKeys: new Set(),
    });
    expect(hits.some((h) => h.rawName === "Ghezouz")).toBe(true);
    expect(hits.some((h) => h.rawName === "Zoe")).toBe(false);

    const dismissed = findFuzzyMergeCandidates({
      accountPseudo: "Ghezzouz",
      accountFirstName: "Max",
      candidates,
      verifiedKeySet: new Set(),
      dismissedKeys: new Set(["ghezouz"]),
    });
    expect(dismissed.length).toBe(0);

    const verified = findFuzzyMergeCandidates({
      accountPseudo: "Ghezzouz",
      accountFirstName: "Max",
      candidates,
      verifiedKeySet: new Set(["ghezouz"]),
      dismissedKeys: new Set(),
    });
    expect(verified.length).toBe(0);
  });
});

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

  it("applies silent promo seniority rules (1A none, 2A 2025, 3A+ 2024 & 2025)", () => {
    const baseState = createCleanCheckinTournamentState();
    const mk = (promo: "1A" | "2A" | "3A+") =>
      evaluatePlayerBadges({
        account: {
          id: `acc-${promo}`,
          pseudo: "TestPlayer",
          firstName: "Test",
          schoolYear: "2026-2027",
        },
        casualGames: [],
        tournamentState: baseState,
        archivedSnapshots: [],
        playerPromos: { testplayer: promo },
      });

    const snap1A = mk("1A");
    expect(snap1A.badges.find((b) => b.definition.id === "seniority-2024")?.unlocked).toBe(false);
    expect(snap1A.badges.find((b) => b.definition.id === "seniority-2025")?.unlocked).toBe(false);

    const snap2A = mk("2A");
    expect(snap2A.badges.find((b) => b.definition.id === "seniority-2024")?.unlocked).toBe(false);
    expect(snap2A.badges.find((b) => b.definition.id === "seniority-2025")?.unlocked).toBe(true);

    const snap3A = mk("3A+");
    expect(snap3A.badges.find((b) => b.definition.id === "seniority-2024")?.unlocked).toBe(true);
    expect(snap3A.badges.find((b) => b.definition.id === "seniority-2025")?.unlocked).toBe(true);

    // Verification de la rarete Legendaire (strictement 4 badges)
    const legendaryIds = snap3A.badges
      .filter((b) => b.definition.rarity === "legendary")
      .map((b) => b.definition.id)
      .sort();
    expect(legendaryIds).toEqual([
      "annual-champion",
      "annual-team-top1",
      "creator",
      "own-creator",
    ]);

    // Les badges secrets ne sont jamais comptes dans totalCount
    const publicCount = snap3A.badges.filter((b) => b.definition.secret !== true).length;
    expect(snap3A.totalCount).toBe(publicCount);
    expect(snap3A.secretUnlockedCount).toBe(0);
    expect(
      snap3A.badges
        .filter((b) => b.definition.secret === true)
        .every((b) => b.unlocked === false),
    ).toBe(true);

    // Verification des badges mensuels cumulatifs et suppression des anciens #2 / #4 / NOV
    const ids = new Set(snap3A.badges.map((b) => b.definition.id));
    expect(ids.has("monthly-top1")).toBe(true);
    expect(ids.has("monthly-team-top1")).toBe(true);
    expect(ids.has("monthly-top3")).toBe(true);
    expect(ids.has("monthly-top10")).toBe(true);
    expect(ids.has("monthly-top2")).toBe(false);
    expect(ids.has("annual-team-top1")).toBe(true);
    expect(ids.has("annual-top3")).toBe(true);
    expect(ids.has("annual-top5")).toBe(true);
    expect(ids.has("annual-top2")).toBe(false);
    expect(ids.has("annual-top4")).toBe(false);
    expect(ids.has("top10-novembre")).toBe(false);

    // Verification cumul sur 2 mois clotures (octobre & novembre 2026)
    const multiMonthGames: CasualGameRecord[] = [
      {
        ...makeBarGame("oct-1", ["TestPlayer", "PartnerA"], ["Opp1", "Opp2"], 1000, 600),
        createdAt: "2026-10-12T18:00:00.000Z",
        completedAt: "2026-10-12T18:30:00.000Z",
      },
      {
        ...makeBarGame("nov-1", ["TestPlayer", "PartnerA"], ["Opp1", "Opp2"], 1000, 550),
        createdAt: "2026-11-18T18:00:00.000Z",
        completedAt: "2026-11-18T18:30:00.000Z",
      },
    ];
    const multiSnap = evaluatePlayerBadges({
      account: {
        id: "acc-multi",
        pseudo: "TestPlayer",
        firstName: "Test",
        schoolYear: "2026-2027",
      },
      casualGames: multiMonthGames,
      tournamentState: baseState,
      archivedSnapshots: [],
    });
    const mTop1 = multiSnap.badges.find((b) => b.definition.id === "monthly-top1");
    expect(mTop1?.unlocked).toBe(true);
    expect(mTop1?.earnedCount).toBe(2);
    expect(mTop1?.earnedMonths).toEqual(["Octobre 2026", "Novembre 2026"]);
  });

  it("unlocks secret badges without leaking them in totalCount", () => {
    const baseState = createCleanCheckinTournamentState();
    const secretGames: CasualGameRecord[] = [
      {
        ...makeBarGame("sec-fanny", ["Hero", "P1"], ["O1", "O2"], 1000, 0),
        createdAt: "2026-12-05T10:00:00.000Z",
        completedAt: "2026-12-05T10:20:00.000Z",
      },
      {
        ...makeBarGame("sec-close", ["Hero", "P2"], ["O1", "O2"], 1010, 1000),
        createdAt: "2026-12-05T11:00:00.000Z",
        completedAt: "2026-12-05T11:20:00.000Z",
      },
      {
        ...makeBarGame("sec-over", ["Hero", "P3"], ["O1", "O2"], 1350, 400),
        createdAt: "2026-12-05T12:00:00.000Z",
        completedAt: "2026-12-05T12:20:00.000Z",
      },
      {
        ...makeBarGame("sec-rem", ["Hero", "P4"], ["O1", "O2"], 1020, 900),
        createdAt: "2026-12-05T13:00:00.000Z",
        completedAt: "2026-12-05T13:20:00.000Z",
        deals: [
          { id: "d1", dealNumber: 1, pointsTeamA: 0, pointsTeamB: 420, specialTag: null },
          { id: "d2", dealNumber: 2, pointsTeamA: 320, pointsTeamB: 0, specialTag: "surcoinche" },
          { id: "d3", dealNumber: 3, pointsTeamA: 700, pointsTeamB: 480, specialTag: null },
        ],
      },
      {
        ...makeBarGame("sec-5", ["Hero", "P5"], ["O1", "O2"], 1000, 700),
        createdAt: "2026-12-05T14:00:00.000Z",
        completedAt: "2026-12-05T14:20:00.000Z",
      },
    ];

    const snap = evaluatePlayerBadges({
      account: {
        id: "acc-hero",
        pseudo: "Hero",
        firstName: "Hero",
        schoolYear: "2026-2027",
      },
      casualGames: secretGames,
      tournamentState: baseState,
      archivedSnapshots: [],
    });

    const isUnlocked = (id: string) =>
      snap.badges.find((b) => b.definition.id === id)?.unlocked === true;

    expect(isUnlocked("secret-fanny")).toBe(true);
    expect(isUnlocked("secret-photo-finish")).toBe(true);
    expect(isUnlocked("secret-overkill")).toBe(true);
    expect(isUnlocked("secret-remontada")).toBe(true);
    expect(isUnlocked("secret-surcoinche")).toBe(true);
    expect(isUnlocked("secret-marathon")).toBe(true);
    expect(isUnlocked("secret-cameleon")).toBe(false);
    expect(snap.secretUnlockedCount).toBe(6);
    expect(snap.totalCount).toBe(
      snap.badges.filter((b) => b.definition.secret !== true).length,
    );
  });

  it("awards 2026 annual-champion, creator and seniority-2026 to gastongast in 2027 even without account", () => {
    const games2026: CasualGameRecord[] = [
      makeBarGame("g-26-1", ["Gastongast", "Partner1"], ["O1", "O2"], 1000, 600),
      makeBarGame("g-26-2", ["Gastongast", "Partner2"], ["O3", "O4"], 1000, 650),
      makeBarGame("g-26-3", ["Gastongast", "Partner3"], ["O5", "O6"], 1000, 500),
    ];

    const snap = evaluatePlayerBadges({
      account: null,
      playerKeys: ["gastongast"],
      casualGames: games2026,
      tournamentState: createCleanCheckinTournamentState(),
      archivedSnapshots: [],
      now: new Date(2027, 0, 1, 12, 0, 0),
    });

    const creator = snap.badges.find((b) => b.definition.id === "creator");
    const sen2026 = snap.badges.find((b) => b.definition.id === "seniority-2026");
    const annualTop1 = snap.badges.find((b) => b.definition.id === "annual-champion");
    const annualTop3 = snap.badges.find((b) => b.definition.id === "annual-top3");
    const annualTop5 = snap.badges.find((b) => b.definition.id === "annual-top5");
    const annualTop10 = snap.badges.find((b) => b.definition.id === "annual-top10");

    expect(creator?.unlocked).toBe(true);
    expect(sen2026?.unlocked).toBe(true);
    expect(annualTop1?.unlocked).toBe(true);
    expect(annualTop1?.earnedMonths).toEqual(["2026"]);
    expect(annualTop3?.unlocked).toBe(true);
    expect(annualTop5?.unlocked).toBe(true);
    expect(annualTop10?.unlocked).toBe(true);
  });
});

import { describe, expect, it } from "vitest";
import {
  computeCombinedAnnualLeaderboard,
  computeEnseirbTeamLeaderboard,
} from "@/lib/casual/casual-store";
import {
  createExcelTestTournamentWithHuitiemesState,
  isUploadedNonRankedExcelTournament,
  normalizeUploadedExcelTournamentState,
} from "@/lib/tournament/excel-test-tournament";
import { createCleanCheckinTournamentState } from "@/lib/tournament/live-store-types";
import { buildExistingPlayerAssociationOptions } from "@/lib/tournament/player-lookup";

describe("Uploaded Excel tournament exclusion & 1000/890 final", () => {
  it("sets Mathis / Showshow as 1000-890 final winners and excludes only this tournament from annual rankings", () => {
    const excelState = createExcelTestTournamentWithHuitiemesState();
    const finalMatch = excelState.matches.find((m) => m.phase === "final");

    expect(finalMatch).toBeDefined();
    expect(finalMatch?.scoreTeamA).toBe(890);
    expect(finalMatch?.scoreTeamB).toBe(1000);
    expect(finalMatch?.status).toBe("completed");
    expect(finalMatch?.winnerTeamId).toBe("team-f3");
    expect(excelState.tournament.status).toBe("completed");
    expect(excelState.tournament.excludeFromAnnualRanking).toBe(true);
    expect(isUploadedNonRankedExcelTournament(excelState)).toBe(true);

    // Exclu du classement individuel ET duos (actif ou archive)
    const indivActive = computeCombinedAnnualLeaderboard([], excelState, [], []);
    const indivArchived = computeCombinedAnnualLeaderboard(
      [],
      createCleanCheckinTournamentState(),
      [],
      [excelState],
    );
    const teamsActive = computeEnseirbTeamLeaderboard([], excelState, [], []);

    expect(indivActive.length).toBe(0);
    expect(indivArchived.length).toBe(0);
    expect(teamsActive.length).toBe(0);

    // Un autre tournoi classique DOIT continuer de compter dans le classement annuel
    const otherTournament = createCleanCheckinTournamentState();
    otherTournament.teams = [
      {
        id: "t1",
        teamName: "Alice / Bob",
        normalizedName: "alice bob",
        player1Name: "Alice",
        player2Name: "Bob",
        checkedIn: true,
        isForfeit: false,
        seedOrder: 1,
        shortCode: "A01",
        promotionLabel: "ENSEIRB",
        player1LinkedAccount: null,
        player2LinkedAccount: null,
      },
      {
        id: "t2",
        teamName: "Chloe / Dan",
        normalizedName: "chloe dan",
        player1Name: "Chloe",
        player2Name: "Dan",
        checkedIn: true,
        isForfeit: false,
        seedOrder: 2,
        shortCode: "A02",
        promotionLabel: "ENSEIRB",
        player1LinkedAccount: null,
        player2LinkedAccount: null,
      },
    ];
    otherTournament.matches = [
      {
        id: "m1",
        phase: "final",
        poolNumber: null,
        poolLabel: null,
        roundNumber: 1,
        bracketSlot: 1,
        tableNumber: 1,
        teamAId: "t1",
        teamBId: "t2",
        seedA: 1,
        seedB: 2,
        scoreTeamA: 1000,
        scoreTeamB: 600,
        targetScore: 1000,
        maxDeals: null,
        dealsPlayed: 5,
        deals: [],
        isDirectFinalScore: true,
        status: "completed",
        winnerTeamId: "t1",
        forfeitTeamId: null,
        lockedByAdmin: false,
        nextMatchId: null,
        nextMatchSlot: null,
        highlightNote: null,
        updatedByRole: "admin",
        updatedAtLabel: "22h00",
      },
    ];

    expect(isUploadedNonRankedExcelTournament(otherTournament)).toBe(false);
    const otherLeaderboard = computeCombinedAnnualLeaderboard(
      [],
      otherTournament,
      [],
      [],
    );
    expect(otherLeaderboard.length).toBe(4);
  });

  it("auto-normalizes an older uploaded Excel snapshot whose final was still 0-0", () => {
    const excelState = createExcelTestTournamentWithHuitiemesState();
    const legacyCopy = {
      ...excelState,
      tournament: {
        ...excelState.tournament,
        status: "final" as const,
        excludeFromAnnualRanking: undefined,
      },
      matches: excelState.matches.map((m) => {
        if (m.id === "ko-final-1") {
          return {
            ...m,
            scoreTeamA: 0,
            scoreTeamB: 0,
            status: "in_progress" as const,
            winnerTeamId: null,
          };
        }
        return m;
      }),
    };

    const normalized = normalizeUploadedExcelTournamentState(legacyCopy);
    const finalMatch = normalized.matches.find((m) => m.id === "ko-final-1");
    expect(normalized.tournament.excludeFromAnnualRanking).toBe(true);
    expect(finalMatch?.scoreTeamA).toBe(890);
    expect(finalMatch?.scoreTeamB).toBe(1000);
    expect(finalMatch?.status).toBe("completed");
    expect(finalMatch?.winnerTeamId).toBe("team-f3");
  });
});

describe("Existing player association & duplicate first-name disambiguation", () => {
  it("distinguishes homonyms by partner name while keeping unique names unchanged", () => {
    const excelState = createExcelTestTournamentWithHuitiemesState();
    const options = buildExistingPlayerAssociationOptions({
      tournamentState: excelState,
      archivedSnapshots: [],
      casualGames: [],
      directory: [],
      verifiedPseudos: [],
    });

    const mathisOptions = options.filter((o) => o.rawName === "Mathis");
    expect(mathisOptions.length).toBe(2);
    expect(mathisOptions.every((o) => o.isDuplicateFirstName)).toBe(true);
    const mathisPartners = mathisOptions.map((o) => o.partnerName).sort();
    expect(mathisPartners).toEqual(["Showshow", "Timeo"]);
    const mathisPseudos = mathisOptions.map((o) => o.suggestedPseudo).sort();
    expect(mathisPseudos).toEqual(["Mathis (Showshow)", "Mathis (Timeo)"]);

    const maxenceOptions = options.filter((o) => o.rawName === "Maxence");
    expect(maxenceOptions.length).toBe(2);
    expect(maxenceOptions.every((o) => o.isDuplicateFirstName)).toBe(true);
    expect(maxenceOptions.map((o) => o.partnerName).sort()).toEqual([
      "Ghezzouz",
      "Thomas",
    ]);

    const gaston = options.find((o) => o.rawName === "Gaston");
    expect(gaston).toBeDefined();
    expect(gaston?.isDuplicateFirstName).toBe(false);
    expect(gaston?.partnerName).toBe("Jules");
    expect(gaston?.suggestedPseudo).toBe("Gaston");
  });
});

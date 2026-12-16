import type {
  PoolStandingSummary,
  QualifiedTeamSeed,
} from "@/lib/tournament/types";
import type { LiveTeamDisplayInfo } from "@/components/live/types";

export type LiveMomentId =
  | "M1_verdict"
  | "M2_repechage"
  | "M3_bracket_deal"
  | "M3_repechage_route"
  | "M3_match_advance"
  | "M4_semifinals"
  | "M5_final";

export type LiveMomentSource = "auto" | "admin" | "demo";

export type DemoRepechageVariant = "4es" | "3es" | "tie";

export type DemoFinalVariant = "intro" | "champion";

export type DirectorPriorityLayer = "moment" | "popup" | "rotation";

export interface BracketAdvancePayload {
  matchId: string;
  winnerTeamId: string;
  winnerName: string;
  winnerNickname: string | null;
  loserName: string;
  scoreLabel: string;
  nextMatchId: string | null;
  nextMatchSlot: "team_a" | "team_b" | null;
}

export interface LiveMomentRequest {
  id: string;
  momentId: LiveMomentId;
  source: LiveMomentSource;
  dedupeKey: string;
  createdAt: string;
  forceReplay: boolean;
  demoVariant?: DemoRepechageVariant;
  demoFinalVariant?: DemoFinalVariant;
  repechageTeamIds?: string[];
  bracketAdvance?: BracketAdvancePayload;
}

export interface LiveMomentTriggerMessage {
  type: "coincheirb:trigger-moment";
  momentId: LiveMomentId;
  source: LiveMomentSource;
  forceReplay: boolean;
  demoVariant?: DemoRepechageVariant;
  demoFinalVariant?: DemoFinalVariant;
  sentAt: string;
}

export interface RepechageMomentPayload {
  candidates: QualifiedTeamSeed[];
  wildcardSlotsAvailable: number;
  wildcardRank: number;
  directTopRank: number;
  teamDisplayById: Record<string, LiveTeamDisplayInfo>;
  isDemoData: boolean;
}

export interface VerdictMomentPayload {
  pools: PoolStandingSummary[];
  qualifiedIds: string[];
  wildcardIds: string[];
  totalQualifiedCount: number;
  directTopRank: number;
  wildcardRank: number | null;
  teamDisplayById: Record<string, LiveTeamDisplayInfo>;
  isDemoData: boolean;
}

export interface KnockoutTeamJourney {
  teamId: string;
  players: string;
  nickname: string | null;
  seed: number | null;
  poolLabel: string;
  poolRankLabel: string;
  pointsScored: number;
  roundsPassedLabel: string;
}

export interface KnockoutDuelShowcase {
  matchId: string;
  label: string;
  targetScore: number;
  tableNumber: number | null;
  teamA: KnockoutTeamJourney;
  teamB: KnockoutTeamJourney;
  scoreTeamA: number;
  scoreTeamB: number;
  winnerSide: "a" | "b" | null;
}

export interface SemifinalsMomentPayload {
  duels: KnockoutDuelShowcase[];
  isDemoData: boolean;
}

export interface EveningSummaryStats {
  totalTeams: number;
  matchesPlayed: number;
  totalPointsScored: number;
  bestAttackName: string;
  bestAttackPoints: number;
  finalScoreText: string;
}

export interface FinalMomentPayload {
  duel: KnockoutDuelShowcase;
  mode: DemoFinalVariant;
  winnerPhotoUrl: string;
  winnerPhotoCaption: string;
  stats: EveningSummaryStats;
  isDemoData: boolean;
}

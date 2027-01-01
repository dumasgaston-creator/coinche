// Catalogue officiel des badges Coinch'Eirb (inspiration Clash Royale)

export type BadgeRarity = "legendary" | "epic" | "rare" | "common";

export type BadgeCategory =
  | "creator"
  | "crowns"
  | "monthly"
  | "seniority"
  | "mastery"
  | "secret";

export type BadgeArtKind =
  | "image"
  | "crown_gold"
  | "crown_silver"
  | "crown_bronze"
  | "month_shield"
  | "year_trophy"
  | "seniority_seal"
  | "mastery_crest";

export interface BadgeDefinition {
  id: string;
  name: string;
  shortLabel: string;
  category: BadgeCategory;
  rarity: BadgeRarity;
  description: string;
  unlockHint: string;
  imageUrl: string | null;
  artKind: BadgeArtKind;
  emblemTag: string;
  targetValue: number;
  // Badge cumulable (ex. plusieurs mois gagnes)
  cumulative?: boolean;
  // Badge secret invisible tant qu'il n'est pas debloque
  secret?: boolean;
  seasonYear?: number;
}

export const CREATOR_PSEUDO_KEY = "gastongast";

// Identifiants utilises pr reperer Gaston en match (parties libres & tournois)
export const CREATOR_PLAYER_KEYS: readonly string[] = [
  "gastongast",
  "gaston",
];

export const OWN_CREATOR_STREAK_TARGET = 3;
export const WINSTREAK_LEGENDARY_TARGET = 20;
export const MAX_EQUIPPED_BADGES = 3;

export const BADGE_RARITY_LABELS: Record<BadgeRarity, string> = {
  legendary: "Légendaire",
  epic: "Épique",
  rare: "Rare",
  common: "Commun",
};

export const BADGE_CATEGORY_TABS: readonly {
  id: "all" | BadgeCategory;
  label: string;
}[] = [
  { id: "all", label: "Tous" },
  { id: "creator", label: "Créateur" },
  { id: "crowns", label: "Couronnes" },
  { id: "monthly", label: "Mois & Année" },
  { id: "seniority", label: "Ancienneté" },
  { id: "mastery", label: "Maîtrises" },
];

export const BADGES_CATALOG: readonly BadgeDefinition[] = [
  // 1. Createur & Own Creator (LEGENDAIRE uniquement avec #1 Annuel)
  {
    id: "creator",
    name: "Creator",
    shortLabel: "Creator",
    category: "creator",
    rarity: "legendary",
    description:
      "Blason royal unique du fondateur de Coinch'Eirb. Exclusivement détenu par @gastongast.",
    unlockHint: "Exclusif au compte fondateur @gastongast.",
    imageUrl: "/assets/badges/creator.webp",
    artKind: "image",
    emblemTag: "CR",
    targetValue: 1,
  },
  {
    id: "own-creator",
    name: "Own Creator",
    shortLabel: "Own Creator",
    category: "creator",
    rarity: "legendary",
    description:
      "Tu as détrôné le fondateur 3 matchs de suite ! La pioche remplace le blason vide de Creator sur ton profil.",
    unlockHint:
      "Battre @gastongast (Gaston) 3 fois d'affilée en 3 matchs face à lui.",
    imageUrl: "/assets/badges/own-creator.webp",
    artKind: "image",
    emblemTag: "OWN",
    targetValue: OWN_CREATOR_STREAK_TARGET,
  },

  // 2. Couronnes de podium tournoi
  {
    id: "crown-gold",
    name: "Couronne d'Or · 1er",
    shortLabel: "1er Tournoi",
    category: "crowns",
    rarity: "epic",
    description: "Vainqueur d'un tournoi officiel Coinch'Eirb (Grande Finale en 1000 pts).",
    unlockHint: "Remporter une finale de tournoi officiel.",
    imageUrl: "/assets/badges/crown-gold.webp",
    artKind: "image",
    emblemTag: "1er",
    targetValue: 1,
  },
  {
    id: "crown-silver",
    name: "Couronne d'Argent · 2e",
    shortLabel: "Finaliste",
    category: "crowns",
    rarity: "rare",
    description: "Finaliste d'une soirée tournoi Coinch'Eirb au BAR.",
    unlockHint: "Atteindre la Grande Finale d'un tournoi.",
    imageUrl: "/assets/badges/crown-silver.webp",
    artKind: "image",
    emblemTag: "2e",
    targetValue: 1,
  },
  {
    id: "crown-bronze",
    name: "Couronne de Bronze · 3e",
    shortLabel: "Demi-finaliste",
    category: "crowns",
    rarity: "rare",
    description: "Dernier carré d'un tournoi Coinch'Eirb (Demi-finales en 700 pts).",
    unlockHint: "Atteindre les Demi-finales d'un tournoi.",
    imageUrl: "/assets/badges/crown-bronze.webp",
    artKind: "image",
    emblemTag: "3e",
    targetValue: 1,
  },

  // 3. Annee (#1 Legendaire, #1 Duo, Top 3, Top 5, Top 10)
  {
    id: "annual-champion",
    name: "Top 1 de l'Année",
    shortLabel: "#1 Annuel",
    category: "monthly",
    rarity: "legendary",
    description: "Numéro 1 absolu du classement général annuel Coinch'Eirb sur toute la saison.",
    unlockHint: "Occuper la 1re place du classement général annuel.",
    imageUrl: "/assets/badges/annual-champion.webp",
    artKind: "image",
    emblemTag: "#1",
    targetValue: 1,
  },
  {
    id: "annual-team-top1",
    name: "Top 1 Équipe de l'Année",
    shortLabel: "#1 Duo An",
    category: "monthly",
    rarity: "legendary",
    description: "Duo numéro 1 du classement par équipe Coinch'Eirb sur toute la saison.",
    unlockHint: "Occuper la 1re place du classement par équipe annuel.",
    imageUrl: "/assets/badges/annual-team-top1.webp",
    artKind: "image",
    emblemTag: "D·#1",
    targetValue: 1,
  },
  {
    id: "annual-top3",
    name: "Top 3 de l'Année",
    shortLabel: "Top 3 An",
    category: "monthly",
    rarity: "epic",
    description: "Podium du classement général annuel Coinch'Eirb sur la saison scolaire.",
    unlockHint: "Finir dans le Top 3 du classement général annuel.",
    imageUrl: "/assets/badges/annual-top3.webp",
    artKind: "image",
    emblemTag: "TOP3",
    targetValue: 1,
  },
  {
    id: "annual-top5",
    name: "Top 5 de l'Année",
    shortLabel: "Top 5 An",
    category: "monthly",
    rarity: "rare",
    description: "Parmi les 5 meilleurs joueurs de la saison Coinch'Eirb.",
    unlockHint: "Finir dans le Top 5 du classement général annuel.",
    imageUrl: "/assets/badges/annual-top5.webp",
    artKind: "image",
    emblemTag: "TOP5",
    targetValue: 1,
  },
  {
    id: "annual-top10",
    name: "Top 10 Annuel",
    shortLabel: "Top 10 An",
    category: "monthly",
    rarity: "rare",
    description: "Membre du Top 10 général Coinch'Eirb sur la saison scolaire.",
    unlockHint: "Entrer dans le Top 10 du classement général annuel.",
    imageUrl: "/assets/badges/annual-top10.webp",
    artKind: "image",
    emblemTag: "TOP10",
    targetValue: 1,
  },

  // 4. Mois (cumulables avec detail exact des mois gagnes)
  {
    id: "monthly-top1",
    name: "Top 1 du Mois",
    shortLabel: "#1 Mois",
    category: "monthly",
    rarity: "epic",
    description: "Numéro 1 mensuel parmi tous les joueurs actifs du BAR. Se cumule à chaque mois gagné.",
    unlockHint: "Finir 1er du classement sur un mois scolaire.",
    imageUrl: "/assets/badges/monthly-top1.webp",
    artKind: "image",
    emblemTag: "M1",
    targetValue: 1,
    cumulative: true,
  },
  {
    id: "monthly-team-top1",
    name: "Top 1 Équipe du Mois",
    shortLabel: "#1 Duo Mois",
    category: "monthly",
    rarity: "epic",
    description: "Meilleur duo du mois au BAR. Se cumule à chaque mois remporté.",
    unlockHint: "Former l'équipe numéro 1 sur un mois scolaire.",
    imageUrl: "/assets/badges/monthly-team-top1.webp",
    artKind: "image",
    emblemTag: "DM1",
    targetValue: 1,
    cumulative: true,
  },
  {
    id: "monthly-top3",
    name: "Top 3 du Mois",
    shortLabel: "Top 3 Mois",
    category: "monthly",
    rarity: "epic",
    description: "Podium mensuel (#1 à #3) parmi tous les joueurs actifs du BAR. Cumulable.",
    unlockHint: "Finir dans le Top 3 sur au moins un mois scolaire.",
    imageUrl: "/assets/badges/monthly-top3.webp",
    artKind: "image",
    emblemTag: "M3",
    targetValue: 1,
    cumulative: true,
  },
  {
    id: "monthly-top10",
    name: "Top 10 du Mois",
    shortLabel: "Top 10 Mois",
    category: "monthly",
    rarity: "rare",
    description: "Classé dans le Top 10 mensuel du BAR. Se cumule à chaque mois réussi.",
    unlockHint: "Finir dans le Top 10 sur au moins un mois scolaire.",
    imageUrl: "/assets/badges/top10-septembre.webp",
    artKind: "image",
    emblemTag: "M10",
    targetValue: 1,
    cumulative: true,
  },

  // 5. Anciennete
  {
    id: "seniority-2024",
    name: "Coinch'Eirb 2024",
    shortLabel: "2024",
    category: "seniority",
    rarity: "rare",
    description: "Présent sur l'édition 2024 de Coinch'Eirb au BAR.",
    unlockHint: "Avoir joué sur l'édition 2024.",
    imageUrl: "/assets/badges/seniority-2024.webp",
    artKind: "image",
    emblemTag: "2024",
    targetValue: 1,
    seasonYear: 2024,
  },
  {
    id: "seniority-2025",
    name: "Coinch'Eirb 2025",
    shortLabel: "2025",
    category: "seniority",
    rarity: "common",
    description: "Pionnier présent sur l'édition 2025 de Coinch'Eirb au BAR.",
    unlockHint: "Avoir joué lors de l'édition 2025.",
    imageUrl: "/assets/badges/seniority-2025.webp",
    artKind: "image",
    emblemTag: "2025",
    targetValue: 1,
    seasonYear: 2025,
  },
  {
    id: "seniority-2026",
    name: "Coinch'Eirb 2026",
    shortLabel: "2026",
    category: "seniority",
    rarity: "common",
    description: "Joueur actif de la saison 2026 Coinch'Eirb.",
    unlockHint: "Jouer au moins une partie ou un tournoi en 2026.",
    imageUrl: "/assets/badges/seniority-2026.webp",
    artKind: "image",
    emblemTag: "2026",
    targetValue: 1,
    seasonYear: 2026,
  },
  {
    id: "seniority-veteran",
    name: "Vétéran du BAR",
    shortLabel: "Vétéran",
    category: "seniority",
    rarity: "epic",
    description: "Fidèle sur au moins 2 saisons ou 25 matchs officiels enregistrés.",
    unlockHint: "Atteindre 25 matchs terminés au club.",
    imageUrl: "/assets/badges/seniority-veteran.webp",
    artKind: "image",
    emblemTag: "25+",
    targetValue: 25,
  },

  // 6. Maitrises & Exploits Coinche
  {
    id: "mastery-winstreak",
    name: "Winstreak ×5",
    shortLabel: "5×W",
    category: "mastery",
    rarity: "rare",
    description: "Série de 5 victoires consécutives toutes parties confondues.",
    unlockHint: "Enchaîner 5 victoires d'affilée en matchs officiels ou au BAR.",
    imageUrl: null,
    artKind: "mastery_crest",
    emblemTag: "5×W",
    targetValue: 5,
  },
  {
    id: "mastery-winstreak-10",
    name: "Winstreak ×10",
    shortLabel: "10×W",
    category: "mastery",
    rarity: "epic",
    description: "Série solide de 10 victoires consécutives sans perdre une seule partie.",
    unlockHint: "Enchaîner 10 victoires d'affilée en matchs officiels ou au BAR.",
    imageUrl: "/assets/badges/winstreak-10.webp",
    artKind: "image",
    emblemTag: "10×W",
    targetValue: 10,
  },
  {
    id: "mastery-winstreak-15",
    name: "Winstreak ×15",
    shortLabel: "15×W",
    category: "mastery",
    rarity: "epic",
    description: "Série impressionnante de 15 victoires d'affilée au club.",
    unlockHint: "Enchaîner 15 victoires d'affilée en matchs officiels ou au BAR.",
    imageUrl: "/assets/badges/winstreak-15.webp",
    artKind: "image",
    emblemTag: "15×W",
    targetValue: 15,
  },
  {
    id: "mastery-winstreak-20",
    name: "Winstreak ×20",
    shortLabel: "20×W",
    category: "mastery",
    rarity: "epic",
    description: "Série impressionnante de 20 victoires consécutives toutes tables confondues.",
    unlockHint: "Enchaîner 20 victoires d'affilée en matchs officiels ou au BAR.",
    imageUrl: "/assets/badges/winstreak-20.webp",
    artKind: "image",
    emblemTag: "20×W",
    targetValue: WINSTREAK_LEGENDARY_TARGET,
  },
  {
    id: "mastery-winstreak-30",
    name: "Winstreak ×30",
    shortLabel: "30×W",
    category: "mastery",
    rarity: "epic",
    description: "Série exceptionnelle de 30 victoires d'affilée : intouchable à la coinche.",
    unlockHint: "Enchaîner 30 victoires d'affilée en matchs officiels ou au BAR.",
    imageUrl: "/assets/badges/winstreak-30.webp",
    artKind: "image",
    emblemTag: "30×W",
    targetValue: 30,
  },
  {
    id: "mastery-capot",
    name: "Maître du Capot",
    shortLabel: "Capot",
    category: "mastery",
    rarity: "epic",
    description: "Avoir participé à 3 capots annoncés et validés en partie.",
    unlockHint: "Valider 3 capots en parties enregistrées.",
    imageUrl: "/assets/badges/mastery-capot.webp",
    artKind: "image",
    emblemTag: "250",
    targetValue: 3,
  },
  {
    id: "mastery-generale",
    name: "Roi de la Générale",
    shortLabel: "Générale",
    category: "mastery",
    rarity: "epic",
    description: "L'exploit ultime à la coinche : une Générale passée (500 pts).",
    unlockHint: "Réussir une Générale enregistrée en match.",
    imageUrl: "/assets/badges/mastery-generale.webp",
    artKind: "image",
    emblemTag: "500",
    targetValue: 1,
  },
  {
    id: "mastery-coinche",
    name: "Tueur de Contrats",
    shortLabel: "Coincheur",
    category: "mastery",
    rarity: "common",
    description: "Amateur de gros risques : 5 coinches ou surcoinches enregistrées.",
    unlockHint: "Cumuler 5 coinches / surcoinches en match.",
    imageUrl: "/assets/badges/mastery-coinche.webp",
    artKind: "image",
    emblemTag: "×4",
    targetValue: 5,
  },
  {
    id: "mastery-duo",
    name: "Duo Inséparable",
    shortLabel: "Duo ×10",
    category: "mastery",
    rarity: "rare",
    description: "10 matchs disputés avec le même partenaire fidèle.",
    unlockHint: "Jouer 10 matchs avec le même partenaire.",
    imageUrl: "/assets/badges/top10-fevrier.webp",
    artKind: "image",
    emblemTag: "DUO",
    targetValue: 10,
  },
  {
    id: "mastery-night-owl",
    name: "Oiseau de Nuit",
    shortLabel: "Minuit+",
    category: "mastery",
    rarity: "common",
    description: "Une partie terminée entre minuit et 5 h du matin au BAR ou en coloc.",
    unlockHint: "Terminer une partie enregistrée après minuit.",
    imageUrl: null,
    artKind: "mastery_crest",
    emblemTag: "00h",
    targetValue: 1,
  },
  {
    id: "mastery-clean",
    name: "Zéro Parlante",
    shortLabel: "Propre",
    category: "mastery",
    rarity: "common",
    description: "10 matchs terminés d'affilée sans aucune pénalité de parlante.",
    unlockHint: "Enchaîner 10 matchs propres sans parlante.",
    imageUrl: null,
    artKind: "mastery_crest",
    emblemTag: "0P",
    targetValue: 10,
  },

  // 7. Secrets (invisibles tant qu'ils ne sont pas debloques)
  {
    id: "secret-fanny",
    name: "La Fanny",
    shortLabel: "Fanny",
    category: "secret",
    rarity: "epic",
    secret: true,
    description: "Victoire parfaite en laissant l'équipe adverse à 0 point.",
    unlockHint: "Badge secret débloqué en match.",
    imageUrl: null,
    artKind: "mastery_crest",
    emblemTag: "0",
    targetValue: 1,
  },
  {
    id: "secret-remontada",
    name: "Remontada",
    shortLabel: "Remontada",
    category: "secret",
    rarity: "epic",
    secret: true,
    description: "Renversement mémorable après avoir accusé au moins 400 points de retard.",
    unlockHint: "Badge secret débloqué en match.",
    imageUrl: null,
    artKind: "mastery_crest",
    emblemTag: "REV",
    targetValue: 1,
  },
  {
    id: "secret-surcoinche",
    name: "Tout-en-Un ×4",
    shortLabel: "Surcoinche",
    category: "secret",
    rarity: "epic",
    secret: true,
    description: "Une donne surcoinchée remportée avec 320 points ou plus dans la poche.",
    unlockHint: "Badge secret débloqué en match.",
    imageUrl: null,
    artKind: "mastery_crest",
    emblemTag: "×4",
    targetValue: 1,
  },
  {
    id: "secret-giant-slayer",
    name: "Chasseur de Géant",
    shortLabel: "Régicide",
    category: "secret",
    rarity: "epic",
    secret: true,
    description: "Avoir fait tomber le numéro 1 actuel du classement annuel en confrontation directe.",
    unlockHint: "Badge secret débloqué en match.",
    imageUrl: null,
    artKind: "mastery_crest",
    emblemTag: "KO",
    targetValue: 1,
  },
  {
    id: "secret-photo-finish",
    name: "Sur le Fil",
    shortLabel: "Sur le Fil",
    category: "secret",
    rarity: "rare",
    secret: true,
    description: "Une victoire arrachée au buzzer avec 20 points d'écart ou moins.",
    unlockHint: "Badge secret débloqué en match.",
    imageUrl: null,
    artKind: "mastery_crest",
    emblemTag: "≤20",
    targetValue: 1,
  },
  {
    id: "secret-marathon",
    name: "Marathonien du BAR",
    shortLabel: "Marathon",
    category: "secret",
    rarity: "rare",
    secret: true,
    description: "5 matchs enregistrés ou plus disputés au cours d'une seule journée.",
    unlockHint: "Badge secret débloqué en match.",
    imageUrl: null,
    artKind: "mastery_crest",
    emblemTag: "5/J",
    targetValue: 5,
  },
  {
    id: "secret-cameleon",
    name: "Caméléon",
    shortLabel: "Caméléon",
    category: "secret",
    rarity: "rare",
    secret: true,
    description: "Au moins une victoire décrochée avec 6 partenaires différents.",
    unlockHint: "Badge secret débloqué en match.",
    imageUrl: null,
    artKind: "mastery_crest",
    emblemTag: "6×",
    targetValue: 6,
  },
  {
    id: "secret-overkill",
    name: "Score Fleuve",
    shortLabel: "1300+",
    category: "secret",
    rarity: "rare",
    secret: true,
    description: "Une partie remportée avec un score d'équipe d'au moins 1300 points.",
    unlockHint: "Badge secret débloqué en match.",
    imageUrl: null,
    artKind: "mastery_crest",
    emblemTag: "1300",
    targetValue: 1,
  },
];

export const PUBLIC_BADGES_COUNT = BADGES_CATALOG.filter(
  (b) => b.secret !== true,
).length;

export function findBadgeById(badgeId: string): BadgeDefinition | null {
  for (const badge of BADGES_CATALOG) {
    if (badge.id === badgeId) {
      return badge;
    }
  }
  return null;
}

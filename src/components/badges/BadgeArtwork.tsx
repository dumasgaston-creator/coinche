"use client";

import type { BadgeDefinition } from "@/lib/badges/badges-catalog";

export interface BadgeArtworkProps {
  badge: BadgeDefinition;
  size: number;
  locked?: boolean;
  // Emplacement vide du badge Creator pr les joueurs qui n'ont pas encore Own Creator
  emptyCreatorSlot?: boolean;
}

interface CrestPalette {
  rimLight: string;
  rimMid: string;
  rimDark: string;
  enamelTop: string;
  enamelBot: string;
  gemLight: string;
  gemDark: string;
}

function resolveCrestPalette(badge: BadgeDefinition): CrestPalette {
  if (badge.id === "monthly-top1" || badge.id === "monthly-team-top1" || badge.id === "annual-team-top1" || badge.id === "annual-champion") {
    return {
      rimLight: "#FFF3B8",
      rimMid: "#F2B62E",
      rimDark: "#8F520B",
      enamelTop: "#A63D1F",
      enamelBot: "#4A1809",
      gemLight: "#FFF8D1",
      gemDark: "#D98218",
    };
  }
  if (badge.id === "monthly-top2" || badge.id === "annual-top2") {
    return {
      rimLight: "#FFFFFF",
      rimMid: "#C9C5BC",
      rimDark: "#5A564E",
      enamelTop: "#3A4048",
      enamelBot: "#171A1F",
      gemLight: "#F5F3EE",
      gemDark: "#8F8A80",
    };
  }
  if (badge.id === "monthly-top3" || badge.id === "annual-top3") {
    return {
      rimLight: "#F2BD8A",
      rimMid: "#C97538",
      rimDark: "#6E3512",
      enamelTop: "#6E3820",
      enamelBot: "#33180C",
      gemLight: "#FFD8A8",
      gemDark: "#A8561A",
    };
  }
  if (badge.id === "annual-top4" || badge.id === "annual-top5") {
    return {
      rimLight: "#F6D98E",
      rimMid: "#C9932B",
      rimDark: "#6B4610",
      enamelTop: "#2B6A49",
      enamelBot: "#153624",
      gemLight: "#FFE49E",
      gemDark: "#A66F12",
    };
  }
  if (badge.id === "seniority-2024") {
    return {
      rimLight: "#E8BC84",
      rimMid: "#A36B38",
      rimDark: "#523215",
      enamelTop: "#4A3322",
      enamelBot: "#21150D",
      gemLight: "#F5CB94",
      gemDark: "#854F1C",
    };
  }
  if (badge.artKind === "crown_bronze") {
    return {
      rimLight: "#F0B682",
      rimMid: "#C4773D",
      rimDark: "#703A16",
      enamelTop: "#573220",
      enamelBot: "#2C180F",
      gemLight: "#FFD88A",
      gemDark: "#B86E14",
    };
  }
  if (badge.artKind === "crown_silver") {
    return {
      rimLight: "#F5F3EE",
      rimMid: "#B6B0A6",
      rimDark: "#5F5A52",
      enamelTop: "#3B342E",
      enamelBot: "#1B1613",
      gemLight: "#FFD77A",
      gemDark: "#C77D16",
    };
  }
  if (badge.artKind === "month_shield" && badge.id !== "monthly-top3") {
    return {
      rimLight: "#FFE394",
      rimMid: "#E8A628",
      rimDark: "#965E0E",
      enamelTop: "#36945E",
      enamelBot: "#1A4D30",
      gemLight: "#FFE49E",
      gemDark: "#C47912",
    };
  }
  if (badge.secret === true) {
    return {
      rimLight: "#FFF0B3",
      rimMid: "#E8A628",
      rimDark: "#8F520B",
      enamelTop: "#3A245C",
      enamelBot: "#160D29",
      gemLight: "#F7D9FF",
      gemDark: "#9E56D6",
    };
  }
  if (
    badge.rarity === "legendary" ||
    badge.id === "annual-champion"
  ) {
    return {
      rimLight: "#FFF0B3",
      rimMid: "#E8A628",
      rimDark: "#8F520B",
      enamelTop: "#C9582A",
      enamelBot: "#6E2610",
      gemLight: "#FFF4C2",
      gemDark: "#D98218",
    };
  }
  if (badge.rarity === "epic" || badge.id === "monthly-top3") {
    return {
      rimLight: "#FFE08C",
      rimMid: "#DC9622",
      rimDark: "#85490E",
      enamelTop: "#B34B24",
      enamelBot: "#5A210F",
      gemLight: "#FFD97D",
      gemDark: "#B55D12",
    };
  }
  if (badge.artKind === "seniority_seal") {
    return {
      rimLight: "#F2CC7E",
      rimMid: "#B88438",
      rimDark: "#634114",
      enamelTop: "#3B2B20",
      enamelBot: "#1C140F",
      gemLight: "#F8CA59",
      gemDark: "#9E5D12",
    };
  }
  return {
    rimLight: "#F5D488",
    rimMid: "#C98C2B",
    rimDark: "#704612",
    enamelTop: "#2E6D49",
    enamelBot: "#193A28",
    gemLight: "#FFE08C",
    gemDark: "#B87414",
  };
}

// Rendu haute qualite : WebP 3D Clash Royale si genere, sinon blason SVG 3D biseaute assorti
export function BadgeArtwork(props: BadgeArtworkProps) {
  const px = props.size;
  const locked = props.locked === true;
  const isEmptySlot = props.emptyCreatorSlot === true;

  if (isEmptySlot) {
    return (
      <svg
        width={px}
        height={px}
        viewBox="0 0 96 96"
        fill="none"
        aria-hidden="true"
        className="badge-art-svg badge-art-empty"
      >
        <path
          d="M48 10 18 22v24c0 20 13 35 30 40 17-5 30-20 30-40V22L48 10Z"
          stroke="currentColor"
          strokeWidth="3.5"
          strokeDasharray="6 5"
          fill="rgba(22, 18, 16, 0.25)"
        />
        <path
          d="m36 33 4-11 8 6 8-6 4 11H36Z"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinejoin="round"
          opacity="0.55"
        />
        <text
          x="48"
          y="60"
          textAnchor="middle"
          fill="currentColor"
          fontSize="14"
          fontWeight="800"
          fontFamily="'Barlow Condensed', sans-serif"
          opacity="0.7"
        >
          VIDE
        </text>
      </svg>
    );
  }

  if (props.badge.imageUrl !== null) {
    let imgClass = "badge-art-img";
    if (locked) {
      imgClass = "badge-art-img badge-art-img-locked";
    }
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={props.badge.imageUrl}
        alt={`Badge ${props.badge.name}`}
        width={px}
        height={px}
        className={imgClass}
        loading="lazy"
      />
    );
  }

  const pal = resolveCrestPalette(props.badge);
  const uid = `cr-${props.badge.id.replace(/[^a-z0-9]/gi, "")}`;
  let svgClass = "badge-art-svg";
  if (locked) {
    svgClass = "badge-art-svg badge-art-svg-locked";
  }

  const showWings =
    props.badge.rarity === "legendary" ||
    props.badge.id === "annual-top10" ||
    props.badge.id === "mastery-winstreak-20" ||
    props.badge.id === "mastery-winstreak-30";

  const showCrown =
    props.badge.artKind === "crown_gold" ||
    props.badge.artKind === "crown_silver" ||
    props.badge.artKind === "crown_bronze" ||
    props.badge.id === "annual-champion" ||
    props.badge.id === "mastery-winstreak-30";

  const showFlames =
    props.badge.id.startsWith("mastery-winstreak") && !showCrown;

  const showStars =
    props.badge.id === "annual-top3" ||
    props.badge.id === "monthly-top3" ||
    props.badge.id === "seniority-2026";

  return (
    <svg
      width={px}
      height={px}
      viewBox="0 0 120 120"
      fill="none"
      aria-hidden="true"
      className={svgClass}
    >
      <defs>
        <linearGradient id={`${uid}-rim`} x1="18" y1="12" x2="102" y2="108" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={pal.rimLight} />
          <stop offset="50%" stopColor={pal.rimMid} />
          <stop offset="100%" stopColor={pal.rimDark} />
        </linearGradient>
        <linearGradient id={`${uid}-enamel`} x1="60" y1="22" x2="60" y2="100" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={pal.enamelTop} />
          <stop offset="100%" stopColor={pal.enamelBot} />
        </linearGradient>
        <linearGradient id={`${uid}-gem`} x1="48" y1="20" x2="72" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={pal.gemLight} />
          <stop offset="100%" stopColor={pal.gemDark} />
        </linearGradient>
      </defs>

      {/* Ailes dorees laterales facon Clash Royale Legendaire */}
      {showWings && (
        <g stroke="#161210" strokeWidth="3.2" strokeLinejoin="round">
          <path
            d="M24 44 L6 36 L14 50 L8 58 L20 62 L14 70 L28 70 Z"
            fill={`url(#${uid}-rim)`}
          />
          <path
            d="M96 44 L114 36 L106 50 L112 58 L100 62 L106 70 L92 70 Z"
            fill={`url(#${uid}-rim)`}
          />
        </g>
      )}

      {/* Couronne de flammes pr paliers Winstreak */}
      {showFlames && (
        <path
          d="M38 30 C36 18 45 14 48 22 C52 10 60 6 62 18 C67 11 76 14 74 24 C81 20 84 28 80 34 Z"
          fill="#F5A623"
          stroke="#161210"
          strokeWidth="3.2"
          strokeLinejoin="round"
        />
      )}

      {/* Couronne royale 3D */}
      {showCrown && (
        <g stroke="#161210" strokeWidth="3.2" strokeLinejoin="round">
          <path
            d="M35 33 L39 14 L50 23 L60 10 L70 23 L81 14 L85 33 Z"
            fill={`url(#${uid}-rim)`}
          />
          <rect x="36" y="29" width="48" height="7" rx="3" fill={`url(#${uid}-rim)`} />
          <polygon points="60,16 64,22 60,27 56,22" fill={`url(#${uid}-gem)`} strokeWidth="2" />
        </g>
      )}

      {/* 3 etoiles ambre en arc pr Top 3 / 2026 */}
      {showStars && (
        <g fill={`url(#${uid}-gem)`} stroke="#161210" strokeWidth="2.4" strokeLinejoin="round">
          <polygon points="60,10 63,18 71,18 65,23 67,31 60,26 53,31 55,23 49,18 57,18" />
          <polygon points="39,17 41,22 47,22 42,26 44,31 39,28 34,31 36,26 31,22 37,22" />
          <polygon points="81,17 83,22 89,22 84,26 86,31 81,28 76,31 78,26 73,22 79,22" />
        </g>
      )}

      {/* Blason principal biseaute a contour epais #161210 */}
      <path
        d="M60 22 L22 34 V63 C22 86 38 103 60 111 C82 103 98 86 98 63 V34 L60 22 Z"
        fill={`url(#${uid}-rim)`}
        stroke="#161210"
        strokeWidth="4.2"
        strokeLinejoin="round"
      />

      {/* Email central en relief */}
      <path
        d="M60 31 L31 41 V62 C31 80 43 94 60 101 C77 94 89 80 89 62 V41 L60 31 Z"
        fill={`url(#${uid}-enamel)`}
        stroke="#161210"
        strokeWidth="2.8"
        strokeLinejoin="round"
      />

      {/* Reflet brillant cartoon haut-gauche */}
      <path
        d="M35 44 L59 36 V60 C46 57 38 61 35 66 Z"
        fill="#FFFDF8"
        opacity="0.14"
      />

      {/* Rivets metalliques Clash Royale */}
      <circle cx="27" cy="40" r="2.6" fill={pal.rimLight} stroke="#161210" strokeWidth="1.6" />
      <circle cx="93" cy="40" r="2.6" fill={pal.rimLight} stroke="#161210" strokeWidth="1.6" />
      <circle cx="60" cy="105" r="3.4" fill={`url(#${uid}-gem)`} stroke="#161210" strokeWidth="1.8" />

      {/* Embleme vectoriel propre pour les 3 badges sans WebP (zero texte) */}
      {props.badge.id === "mastery-winstreak" && (
        <g stroke="#161210" strokeWidth="2.4" strokeLinejoin="round">
          <path
            d="M40 74 C36 62 42 56 46 61 C48 48 56 44 60 40 C64 44 72 48 74 61 C78 56 84 62 80 74 C76 84 67 89 60 90 C53 89 44 84 40 74 Z"
            fill="#F5A623"
          />
          <path
            d="M60 51 C54 60 47 64 47 71 C47 76 51 79 56 79 C57.5 79 58.6 78.4 59.3 77.5 L57 85 H63 L60.7 77.5 C61.4 78.4 62.5 79 64 79 C69 79 73 76 73 71 C73 64 66 60 60 51 Z"
            fill={`url(#${uid}-gem)`}
          />
        </g>
      )}

      {props.badge.id === "mastery-night-owl" && (
        <g stroke="#161210" strokeWidth="2.4" strokeLinejoin="round">
          <path
            d="M64 46 A20 20 0 1 0 78 79 A16 16 0 1 1 64 46 Z"
            fill={`url(#${uid}-gem)`}
          />
          <polygon points="73,53 75,58 80,58 76,61 77,66 73,63 69,66 70,61 66,58 71,58" fill="#FFF0B3" strokeWidth="1.6" />
          <polygon points="56,47 57.5,51 61,51 58.2,53 59,56.5 56,54.5 53,56.5 53.8,53 51,51 54.5,51" fill="#FFF0B3" strokeWidth="1.4" />
        </g>
      )}

      {props.badge.id === "mastery-clean" && (
        <g stroke="#161210" strokeWidth="2.6" strokeLinejoin="round">
          <circle cx="60" cy="66" r="20" fill={`url(#${uid}-rim)`} />
          <circle cx="60" cy="66" r="14.5" fill={`url(#${uid}-gem)`} strokeWidth="2" />
          <path
            d="M52 66 L58 72 L69 59"
            fill="none"
            stroke="#161210"
            strokeWidth="4.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      )}

      {/* Emblemes vectoriels propres pour les badges secrets (zero texte) */}
      {props.badge.id === "secret-fanny" && (
        <g stroke="#161210" strokeWidth="2.6" strokeLinejoin="round">
          <ellipse cx="60" cy="65" rx="16" ry="20" fill={`url(#${uid}-gem)`} />
          <ellipse cx="60" cy="65" rx="7.5" ry="11.5" fill={pal.enamelBot} strokeWidth="2" />
          <circle cx="60" cy="40" r="3" fill={pal.rimLight} strokeWidth="1.6" />
        </g>
      )}

      {props.badge.id === "secret-remontada" && (
        <g stroke="#161210" strokeWidth="2.4" strokeLinejoin="round">
          <path
            d="M39 76 L50 82 L66 56 L73 61 L78 44 L61 48 L67 52 L50 72 L42 67 Z"
            fill={`url(#${uid}-rim)`}
          />
          <polygon points="78,44 82,53 73,52" fill={`url(#${uid}-gem)`} strokeWidth="1.8" />
        </g>
      )}

      {props.badge.id === "secret-surcoinche" && (
        <g stroke="#161210" strokeWidth="2.4" strokeLinejoin="round">
          <path
            d="M64 41 L45 68 H59 L54 88 L76 59 H62 Z"
            fill={`url(#${uid}-rim)`}
          />
          <circle cx="46" cy="49" r="3.2" fill={`url(#${uid}-gem)`} strokeWidth="1.6" />
          <circle cx="76" cy="79" r="3.2" fill={`url(#${uid}-gem)`} strokeWidth="1.6" />
        </g>
      )}

      {props.badge.id === "secret-giant-slayer" && (
        <g stroke="#161210" strokeWidth="2.4" strokeLinejoin="round">
          <path d="M40 77 L78 44" stroke={`url(#${uid}-rim)`} strokeWidth="5.5" strokeLinecap="round" />
          <path d="M42 74 L51 82" stroke="#161210" strokeWidth="4.2" strokeLinecap="round" />
          <path
            d="M41 53 L46 43 L54 50 L60 40 L66 50 L74 43 L79 53"
            fill="none"
            stroke={`url(#${uid}-gem)`}
            strokeWidth="3.6"
            strokeLinecap="round"
          />
        </g>
      )}

      {props.badge.id === "secret-photo-finish" && (
        <g stroke="#161210" strokeWidth="2.4" strokeLinejoin="round">
          <circle cx="60" cy="67" r="18" fill={`url(#${uid}-rim)`} />
          <circle cx="60" cy="67" r="12.5" fill={pal.enamelBot} strokeWidth="2" />
          <rect x="55" y="42" width="10" height="5" rx="2" fill={`url(#${uid}-rim)`} />
          <path d="M60 67 V58 M60 67 L67 71" stroke={`url(#${uid}-gem)`} strokeWidth="3.2" strokeLinecap="round" />
        </g>
      )}

      {props.badge.id === "secret-marathon" && (
        <g stroke="#161210" strokeWidth="2.4" strokeLinejoin="round">
          <path
            d="M45 45 H75 L64 65 L75 85 H45 L56 65 Z"
            fill={`url(#${uid}-rim)`}
          />
          <path d="M51 51 H69 L60 62 Z" fill={`url(#${uid}-gem)`} strokeWidth="1.6" />
          <path d="M52 81 H68 L60 72 Z" fill={`url(#${uid}-gem)`} strokeWidth="1.6" />
        </g>
      )}

      {props.badge.id === "secret-cameleon" && (
        <g stroke="#161210" strokeWidth="2.2" strokeLinejoin="round">
          <polygon points="60,42 78,53 78,75 60,86 42,75 42,53" fill={`url(#${uid}-rim)`} />
          <polygon points="60,48 73,56 60,64 47,56" fill={`url(#${uid}-gem)`} strokeWidth="1.6" />
          <polygon points="47,56 60,64 60,79 47,71" fill="#6B3FA0" strokeWidth="1.6" />
          <polygon points="73,56 73,71 60,79 60,64" fill="#D99422" strokeWidth="1.6" />
        </g>
      )}

      {props.badge.id === "secret-overkill" && (
        <g stroke="#161210" strokeWidth="2.4" strokeLinejoin="round">
          <path
            d="M60 40 L65 55 L81 55 L68 65 L73 81 L60 71 L47 81 L52 65 L39 55 L55 55 Z"
            fill={`url(#${uid}-rim)`}
          />
          <circle cx="60" cy="61" r="6" fill={`url(#${uid}-gem)`} strokeWidth="1.8" />
        </g>
      )}

      {props.badge.id !== "mastery-winstreak" &&
        props.badge.id !== "mastery-night-owl" &&
        props.badge.id !== "mastery-clean" &&
        props.badge.secret !== true && (
          <>
            <text
              x="60"
              y="74"
              textAnchor="middle"
              fill="#161210"
              fontSize="24"
              fontWeight="800"
              fontFamily="'Barlow Condensed', sans-serif"
              letterSpacing="0.03em"
              dy="2"
            >
              {props.badge.emblemTag}
            </text>
            <text
              x="60"
              y="74"
              textAnchor="middle"
              fill="#FFFDF8"
              fontSize="24"
              fontWeight="800"
              fontFamily="'Barlow Condensed', sans-serif"
              letterSpacing="0.03em"
            >
              {props.badge.emblemTag}
            </text>
          </>
        )}
    </svg>
  );
}

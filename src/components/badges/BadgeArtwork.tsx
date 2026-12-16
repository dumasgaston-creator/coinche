"use client";

import type { BadgeDefinition } from "@/lib/badges/badges-catalog";

export interface BadgeArtworkProps {
  badge: BadgeDefinition;
  size: number;
  locked?: boolean;
  // Emplacement vide du badge Creator pr les joueurs qui n'ont pas encore Own Creator
  emptyCreatorSlot?: boolean;
}

// Affiche le visuel Clash Royale (WebP genere) ou un blason SVG propre pr les futurs badges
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

  // Blason SVG provisoire (style Clash Royale sobre) pr les badges non encore illustres
  let rimColor = "#C9A15C";
  let fillColor = "#3A2C23";
  let accentColor = "#E8A628";

  if (props.badge.artKind === "crown_gold" || props.badge.rarity === "legendary") {
    rimColor = "#E8A628";
    fillColor = "#7A341A";
    accentColor = "#FFE29A";
  } else if (props.badge.artKind === "crown_silver") {
    rimColor = "#C9C5BD";
    fillColor = "#3D3834";
    accentColor = "#F5F2EC";
  } else if (props.badge.artKind === "crown_bronze") {
    rimColor = "#C77D4E";
    fillColor = "#4C2B1B";
    accentColor = "#F2B88B";
  } else if (props.badge.artKind === "month_shield") {
    rimColor = "#2D7D4E";
    fillColor = "#1F3B2B";
    accentColor = "#9CE0B8";
  } else if (props.badge.artKind === "seniority_seal") {
    rimColor = "#B88438";
    fillColor = "#2E241E";
    accentColor = "#E8A628";
  } else if (props.badge.artKind === "mastery_crest") {
    rimColor = "#A64622";
    fillColor = "#2D1C15";
    accentColor = "#F5B841";
  }

  let svgClass = "badge-art-svg";
  if (locked) {
    svgClass = "badge-art-svg badge-art-svg-locked";
  }

  return (
    <svg
      width={px}
      height={px}
      viewBox="0 0 96 96"
      fill="none"
      aria-hidden="true"
      className={svgClass}
    >
      <path
        d="M48 11 19 22v23c0 19 12.5 34 29 39 16.5-5 29-20 29-39V22L48 11Z"
        fill={fillColor}
        stroke={rimColor}
        strokeWidth="5"
        strokeLinejoin="round"
      />
      <path
        d="M48 19 26 27.5v17c0 14.5 9.5 26 22 30 12.5-4 22-15.5 22-30v-17L48 19Z"
        stroke={accentColor}
        strokeWidth="1.5"
        strokeOpacity="0.45"
      />
      {(props.badge.artKind === "crown_gold" ||
        props.badge.artKind === "crown_silver" ||
        props.badge.artKind === "crown_bronze" ||
        props.badge.artKind === "year_trophy") && (
        <path
          d="m35 39 3.5-11 9.5 7 9.5-7 3.5 11H35Z"
          fill={accentColor}
          stroke="#161210"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      )}
      <text
        x="48"
        y="61"
        textAnchor="middle"
        fill="#FFFDF8"
        fontSize="17"
        fontWeight="800"
        fontFamily="'Barlow Condensed', sans-serif"
        letterSpacing="0.04em"
      >
        {props.badge.emblemTag}
      </text>
    </svg>
  );
}

"use client";

import type { EveningRecapPayload } from "@/lib/recap/types";

export type RecapExportKind = "champions" | "personal";

// Genere une image PNG 1080x1920 propre aux couleurs Coinch'Eirb sans dependance externe
export async function exportRecapStoryPng(
  payload: EveningRecapPayload,
  kind: RecapExportKind,
): Promise<boolean> {
  if (typeof document === "undefined") {
    return false;
  }

  const width = 1080;
  const height = 1920;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (ctx === null) {
    return false;
  }

  // Fond papier cartonne Coinch'Eirb (#F7F2E8)
  ctx.fillStyle = "#F7F2E8";
  ctx.fillRect(0, 0, width, height);

  // Bandeau superieur ambre
  ctx.fillStyle = "#E8A628";
  ctx.fillRect(0, 0, width, 18);

  // Cadre central carte (#FFFDF8)
  ctx.fillStyle = "#FFFDF8";
  ctx.strokeStyle = "#E8A628";
  ctx.lineWidth = 6;
  ctx.fillRect(72, 140, width - 144, height - 280);
  ctx.strokeRect(72, 140, width - 144, height - 280);

  // En-tete marque
  ctx.fillStyle = "#A64622";
  ctx.font = "700 32px 'Plus Jakarta Sans', sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("COINCH'EIRB · ENSEIRB-MATMECA", width / 2, 235);

  ctx.fillStyle = "#161210";
  ctx.font = "800 72px 'Barlow Condensed', sans-serif";

  if (kind === "personal" && payload.personalJourney !== null) {
    const p = payload.personalJourney;
    ctx.fillText("MON PARCOURS DU SOIR", width / 2, 340);

    ctx.fillStyle = "#E8A628";
    ctx.fillRect(width / 2 - 120, 380, 240, 8);

    ctx.fillStyle = "#161210";
    ctx.font = "800 84px 'Barlow Condensed', sans-serif";
    ctx.fillText(p.playersLabel.toUpperCase(), width / 2, 520);

    ctx.fillStyle = "#A64622";
    ctx.font = "700 40px 'Plus Jakarta Sans', sans-serif";
    ctx.fillText(p.teamName, width / 2, 585);

    const blocks: Array<{ label: string; value: string; accent: string }> = [
      { label: "RANG DU SOIR", value: p.eveningRankLabel, accent: "#E8A628" },
      {
        label: "POINTS MARQUÉS",
        value: `${p.eveningPoints.toLocaleString("fr-FR")} PTS`,
        accent: "#2D7D4E",
      },
      {
        label: "BILAN MATCHS",
        value: `${p.matchesWon} V / ${p.matchesPlayed} JOUÉS`,
        accent: "#161210",
      },
      {
        label: "CLASSEMENT ANNUEL",
        value: `#${p.annualRankAfter}`,
        accent: "#A64622",
      },
    ];

    blocks.forEach((b, idx) => {
      const top = 690 + idx * 215;
      ctx.fillStyle = "#F7F2E8";
      ctx.strokeStyle = b.accent;
      ctx.lineWidth = 4;
      ctx.fillRect(140, top, width - 280, 175);
      ctx.strokeRect(140, top, width - 280, 175);

      ctx.fillStyle = "#5C4F45";
      ctx.font = "700 28px 'Plus Jakarta Sans', sans-serif";
      ctx.fillText(b.label, width / 2, top + 62);

      ctx.fillStyle = "#161210";
      ctx.font = "800 66px 'Barlow Condensed', sans-serif";
      ctx.fillText(b.value, width / 2, top + 138);
    });
  } else {
    ctx.fillText("CHAMPIONS DE LA SOIRÉE", width / 2, 340);

    ctx.fillStyle = "#E8A628";
    ctx.fillRect(width / 2 - 120, 380, 240, 8);

    // Enseignes decoratives vectorielles
    ctx.fillStyle = "#E8A628";
    ctx.font = "700 54px serif";
    ctx.fillText("♠   ♥   ♦   ♣", width / 2, 475);

    ctx.fillStyle = "#161210";
    ctx.font = "800 104px 'Barlow Condensed', sans-serif";
    ctx.fillText(payload.champion.playersLabel.toUpperCase(), width / 2, 635);

    ctx.fillStyle = "#A64622";
    ctx.font = "700 44px 'Plus Jakarta Sans', sans-serif";
    ctx.fillText(payload.champion.teamName, width / 2, 710);

    // Encart score final
    ctx.fillStyle = "#221B17";
    ctx.fillRect(150, 820, width - 300, 270);
    ctx.fillStyle = "#E8A628";
    ctx.font = "700 32px 'Plus Jakarta Sans', sans-serif";
    ctx.fillText("GRANDE FINALE · 1000 PTS", width / 2, 895);

    ctx.fillStyle = "#FFFDF8";
    ctx.font = "800 96px 'Barlow Condensed', sans-serif";
    ctx.fillText(
      `${payload.finalDuel.scoreA} – ${payload.finalDuel.scoreB}`,
      width / 2,
      1005,
    );

    ctx.fillStyle = "#DFD4C0";
    ctx.font = "600 32px 'Plus Jakarta Sans', sans-serif";
    ctx.fillText(
      `${payload.finalDuel.teamAPlayers} vs ${payload.finalDuel.teamBPlayers}`,
      width / 2,
      1062,
    );

    // Top 3 annuel
    ctx.fillStyle = "#161210";
    ctx.font = "800 46px 'Barlow Condensed', sans-serif";
    ctx.fillText("PODIUM ANNUEL MIS À JOUR", width / 2, 1210);

    const top3 = payload.annualTop10.slice(0, 3);
    top3.forEach((row, idx) => {
      const y = 1295 + idx * 100;
      ctx.fillStyle = "#F7F2E8";
      ctx.fillRect(160, y - 56, width - 320, 78);
      ctx.fillStyle = "#161210";
      ctx.font = "800 40px 'Barlow Condensed', sans-serif";
      ctx.fillText(
        `#${row.rankAfter}  ${row.displayName}  ·  ${row.pointsAfter} PTS`,
        width / 2,
        y,
      );
    });
  }

  // Pied de carte
  ctx.fillStyle = "#5C4F45";
  ctx.font = "600 28px 'Plus Jakarta Sans', sans-serif";
  ctx.fillText(payload.dateLabel, width / 2, height - 185);

  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((result) => resolve(result), "image/png");
  });
  if (blob === null) {
    return false;
  }

  let fileName = "coincheirb-champions.png";
  if (kind === "personal") {
    fileName = "coincheirb-mon-parcours.png";
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1500);

  return true;
}

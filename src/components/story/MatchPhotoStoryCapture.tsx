"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { CameraIcon, TrophyIcon } from "@/components/icons/Icons";
import { ChampionsStoryPreview } from "@/components/story/ChampionsStoryPreview";

export interface MatchPhotoStoryCaptureProps {
  matchId: string;
  winnerLabel: string;
  opponentLabel: string;
  scoreWinner: number;
  scoreLoser: number;
  storyLabel?: string;
  headline?: string;
}

export function resolveCasualStoryProps(game: {
  id: string;
  teamA: [string, string];
  teamB: [string, string];
  scoreA: number;
  scoreB: number;
  winnerSide: "team_a" | "team_b" | null;
  locationLabel: string;
}): MatchPhotoStoryCaptureProps {
  const pairA = `${game.teamA[0]} & ${game.teamA[1]}`;
  const pairB = `${game.teamB[0]} & ${game.teamB[1]}`;
  const aWon = game.winnerSide === "team_a" || (game.winnerSide === null && game.scoreA >= game.scoreB);
  if (aWon) {
    return {
      matchId: game.id,
      winnerLabel: pairA,
      opponentLabel: pairB,
      scoreWinner: game.scoreA,
      scoreLoser: game.scoreB,
      storyLabel: `${game.locationLabel} · Coinch'Eirb`,
      headline: "Victoire",
    };
  }
  return {
    matchId: game.id,
    winnerLabel: pairB,
    opponentLabel: pairA,
    scoreWinner: game.scoreB,
    scoreLoser: game.scoreA,
    storyLabel: `${game.locationLabel} · Coinch'Eirb`,
    headline: "Victoire",
  };
}

export function resolveTournamentStoryProps(params: {
  matchId: string;
  teamAName: string;
  teamBName: string;
  scoreA: number;
  scoreB: number;
  isFinalWinner: boolean;
}): MatchPhotoStoryCaptureProps {
  let headline = "Victoire";
  let storyLabel = "Tournoi Coinch'Eirb";
  if (params.isFinalWinner) {
    headline = "Champions";
    storyLabel = "Vainqueurs du Tournoi · Coinch'Eirb";
  }
  if (params.scoreA >= params.scoreB) {
    return {
      matchId: params.matchId,
      winnerLabel: params.teamAName,
      opponentLabel: params.teamBName,
      scoreWinner: params.scoreA,
      scoreLoser: params.scoreB,
      storyLabel,
      headline,
    };
  }
  return {
    matchId: params.matchId,
    winnerLabel: params.teamBName,
    opponentLabel: params.teamAName,
    scoreWinner: params.scoreB,
    scoreLoser: params.scoreA,
    storyLabel,
    headline,
  };
}

const MATCH_PHOTO_STORAGE_PREFIX = "coincheirb-match-photo-";
const MAX_UPLOAD_BYTES = 12 * 1024 * 1024;
const ALLOWED_IMAGE_MIME = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/avif",
  "image/heic",
  "image/heif",
]);

function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const maxSide = 960;
        let targetW = img.naturalWidth;
        let targetH = img.naturalHeight;
        if (targetW > maxSide || targetH > maxSide) {
          const ratio = Math.min(maxSide / targetW, maxSide / targetH);
          targetW = Math.max(1, Math.round(targetW * ratio));
          targetH = Math.max(1, Math.round(targetH * ratio));
        }
        const canvas = document.createElement("canvas");
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext("2d");
        if (ctx === null) {
          URL.revokeObjectURL(objectUrl);
          reject(new Error("Canvas indisponible"));
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const compressed = canvas.toDataURL("image/jpeg", 0.84);
        URL.revokeObjectURL(objectUrl);
        resolve(compressed);
      } catch (err) {
        URL.revokeObjectURL(objectUrl);
        reject(err);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error("Format image non lisible"));
    };
    img.src = objectUrl;
  });
}

// Bloc fin de partie : permet de prendre les joueurs en photo et lancer la Story animee
export function MatchPhotoStoryCapture(props: MatchPhotoStoryCaptureProps) {
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [storyOpen, setStoryOpen] = useState<boolean>(false);

  const cameraInputRef = useRef<HTMLInputElement | null>(null);
  const galleryInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") {
      return;
    }
    try {
      const saved = window.localStorage.getItem(
        `${MATCH_PHOTO_STORAGE_PREFIX}${props.matchId}`,
      );
      if (saved !== null && saved.startsWith("data:image/")) {
        setPhotoUrl(saved);
      } else {
        setPhotoUrl(null);
      }
    } catch {
      setPhotoUrl(null);
    }
  }, [props.matchId]);

  async function handleFileSelect(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file === undefined) {
      return;
    }
    setErrorMsg(null);
    const mime = file.type.toLowerCase();
    if (mime.length > 0 && !ALLOWED_IMAGE_MIME.has(mime)) {
      setErrorMsg("Choisis une vraie image (JPG, PNG ou WebP).");
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setErrorMsg("Photo trop lourde (max 12 Mo).");
      return;
    }
    setBusy(true);
    try {
      const compressed = await compressImageToDataUrl(file);
      setPhotoUrl(compressed);
      try {
        window.localStorage.setItem(
          `${MATCH_PHOTO_STORAGE_PREFIX}${props.matchId}`,
          compressed,
        );
      } catch {
        // quota local plein, la story reste affichable quand meme
      }
      setStoryOpen(true);
    } catch {
      setErrorMsg("Impossible de lire cette photo, essaie en JPG/PNG.");
    } finally {
      setBusy(false);
    }
  }

  let activeStoryLabel = "Victoire au BAR · Coinch'Eirb";
  if (props.storyLabel !== undefined && props.storyLabel.length > 0) {
    activeStoryLabel = props.storyLabel;
  }

  let activeHeadline = "Victoire";
  if (props.headline !== undefined && props.headline.length > 0) {
    activeHeadline = props.headline;
  }

  let cameraBtnLabel = "Prendre en photo";
  if (busy) {
    cameraBtnLabel = "Préparation...";
  }

  return (
    <div
      style={{
        width: "100%",
        marginTop: "10px",
        padding: "12px",
        borderRadius: "12px",
        backgroundColor: "rgba(232, 166, 40, 0.08)",
        border: "1.5px solid rgba(232, 166, 40, 0.45)",
        display: "flex",
        flexDirection: "column",
        gap: "10px",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "10px",
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <CameraIcon size={17} style={{ color: "#E8A628", flexShrink: 0 }} />
          <div>
            <div style={{ fontSize: "13px", fontWeight: 700 }}>
              Créer la Story de fin de partie
            </div>
            <div style={{ fontSize: "11.5px", color: "var(--ink-muted)" }}>
              Prends {props.winnerLabel} en photo pour lancer l&apos;animation Champions
            </div>
          </div>
        </div>

        {photoUrl !== null && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={photoUrl}
            alt={`Photo de ${props.winnerLabel}`}
            width={44}
            height={44}
            style={{
              width: "44px",
              height: "44px",
              borderRadius: "999px",
              objectFit: "cover",
              border: "2px solid #E8A628",
              display: "block",
            }}
          />
        )}
      </div>

      {/* Inputs camera + galerie caches */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(e) => {
          void handleFileSelect(e);
        }}
        style={{ display: "none" }}
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/*"
        onChange={(e) => {
          void handleFileSelect(e);
        }}
        style={{ display: "none" }}
      />

      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
        <button
          type="button"
          className="btn btn-sm btn-primary"
          disabled={busy}
          onClick={() => {
            cameraInputRef.current?.click();
          }}
        >
          <CameraIcon size={14} />
          <span>{cameraBtnLabel}</span>
        </button>

        <button
          type="button"
          className="btn btn-sm btn-secondary"
          disabled={busy}
          onClick={() => {
            galleryInputRef.current?.click();
          }}
        >
          <span>Galerie</span>
        </button>

        {photoUrl !== null && (
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={() => setStoryOpen(true)}
            style={{ borderColor: "#E8A628", color: "#E8A628" }}
          >
            <TrophyIcon size={14} />
            <span>Voir la Story</span>
          </button>
        )}
      </div>

      {errorMsg !== null && (
        <p style={{ margin: 0, fontSize: "12px", color: "#C8342B", fontWeight: 600 }}>
          {errorMsg}
        </p>
      )}

      {storyOpen && photoUrl !== null && (
        <ChampionsStoryPreview
          modal
          singleSlide
          photoUrl={photoUrl}
          teamLabel={props.winnerLabel}
          opponentName={props.opponentLabel}
          scoreWinner={props.scoreWinner}
          scoreLoser={props.scoreLoser}
          storyLabel={activeStoryLabel}
          headline={activeHeadline}
          onClose={() => setStoryOpen(false)}
        />
      )}
    </div>
  );
}

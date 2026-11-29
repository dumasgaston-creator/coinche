"use client";

const PASSKEY_PLAYER_CRED_KEY = "coincheirb-passkey-player-cred-id";
const PASSKEY_ADMIN_CRED_KEY = "coincheirb-passkey-admin-cred-id";

function base64UrlToUint8Array(base64Url: string): Uint8Array {
  const padded = base64Url.replace(/-/g, "+").replace(/_/g, "/");
  let pad = "";
  const rem = padded.length % 4;
  if (rem === 2) {
    pad = "==";
  } else if (rem === 3) {
    pad = "=";
  }
  const binary = window.atob(padded + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function arrayBufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i] ?? 0);
  }
  return window
    .btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

export function isWebAuthnFaceIdSupported(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  return (
    typeof window.PublicKeyCredential !== "undefined" &&
    typeof navigator.credentials !== "undefined"
  );
}

export function hasSavedPasskeyOnDevice(
  targetType: "player" | "admin",
): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  try {
    let key = PASSKEY_PLAYER_CRED_KEY;
    if (targetType === "admin") {
      key = PASSKEY_ADMIN_CRED_KEY;
    }
    const stored = window.localStorage.getItem(key);
    return stored !== null && stored.trim().length > 6;
  } catch {
    return false;
  }
}

/**
 * Active Face ID / Touch ID (WebAuthn Passkey) sur l'appareil courant
 * pour le compte joueur ou le poste Admin.
 */
export async function registerFaceIdPasskey(
  targetType: "player" | "admin",
): Promise<{ ok: boolean; message: string }> {
  if (!isWebAuthnFaceIdSupported()) {
    return {
      ok: false,
      message:
        "Face ID / Touch ID (WebAuthn) n'est pas disponible sur ce navigateur.",
    };
  }

  try {
    const challengeRes = await fetch("/api/auth/passkey", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "challenge", targetType }),
    });

    if (!challengeRes.ok) {
      return {
        ok: false,
        message: "Impossible d'initialiser Face ID avec le serveur.",
      };
    }

    const challengeData = (await challengeRes.json()) as {
      challengeB64: string;
      challengeToken: string;
      userName: string;
      userDisplay: string;
    };

    const challengeBytes = base64UrlToUint8Array(challengeData.challengeB64);
    const userIdBytes = new TextEncoder().encode(
      `${targetType}:${challengeData.userName}`,
    );

    const credential = (await navigator.credentials.create({
      publicKey: {
        challenge: challengeBytes.buffer as ArrayBuffer,
        rp: {
          name: "Coinch'Eirb ENSEIRB",
          id: window.location.hostname,
        },
        user: {
          id: userIdBytes.buffer as ArrayBuffer,
          name: challengeData.userName,
          displayName: challengeData.userDisplay,
        },
        pubKeyCredParams: [
          { type: "public-key", alg: -7 }, // ES256 (iPhone Face ID / Touch ID / Android)
          { type: "public-key", alg: -257 }, // RS256 (Windows Hello / fallback)
        ],
        authenticatorSelection: {
          authenticatorAttachment: "platform",
          userVerification: "required",
          residentKey: "preferred",
        },
        timeout: 60000,
        attestation: "none",
      },
    })) as PublicKeyCredential | null;

    if (credential === null) {
      return { ok: false, message: "Activation Face ID annulée." };
    }

    const attestationResp =
      credential.response as AuthenticatorAttestationResponse;
    if (typeof attestationResp.getPublicKey !== "function") {
      return {
        ok: false,
        message: "Ce navigateur ne supporte pas l'export SPKI Passkey.",
      };
    }

    const pubKeyBuffer = attestationResp.getPublicKey();
    if (pubKeyBuffer === null) {
      return {
        ok: false,
        message: "Impossible de lire la clé publique Face ID.",
      };
    }

    let alg = -7;
    if (typeof attestationResp.getPublicKeyAlgorithm === "function") {
      alg = attestationResp.getPublicKeyAlgorithm();
    }

    const credentialId = arrayBufferToBase64Url(credential.rawId);
    const publicKeySpkiB64 = arrayBufferToBase64Url(pubKeyBuffer);
    const clientDataJSONB64 = arrayBufferToBase64Url(
      attestationResp.clientDataJSON,
    );

    const saveRes = await fetch("/api/auth/passkey", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "register",
        targetType,
        credentialId,
        publicKeySpkiB64,
        algorithm: alg,
        challengeToken: challengeData.challengeToken,
        clientDataJSONB64,
      }),
    });

    const saveJson = (await saveRes.json().catch(() => null)) as {
      ok?: boolean;
      error?: string;
    } | null;

    if (!saveRes.ok) {
      return {
        ok: false,
        message: saveJson?.error ?? "Échec de l'enregistrement Face ID.",
      };
    }

    try {
      let storageKey = PASSKEY_PLAYER_CRED_KEY;
      if (targetType === "admin") {
        storageKey = PASSKEY_ADMIN_CRED_KEY;
      }
      window.localStorage.setItem(storageKey, credentialId);
    } catch {
      // Ignore
    }

    return {
      ok: true,
      message:
        "Face ID / Touch ID activé ! Tu pourras te connecter en 1 seconde.",
    };
  } catch {
    return {
      ok: false,
      message: "Vérification Face ID / Touch ID interrompue.",
    };
  }
}

/**
 * Déverrouille instantanément le compte joueur ou le poste Admin avec Face ID / Touch ID.
 */
export async function authenticateWithFaceIdPasskey(
  targetType: "player" | "admin",
): Promise<{
  ok: boolean;
  targetType?: "player" | "admin";
  message: string;
}> {
  if (!isWebAuthnFaceIdSupported()) {
    return {
      ok: false,
      message: "Face ID / Touch ID n'est pas disponible sur cet appareil.",
    };
  }

  try {
    const challengeRes = await fetch("/api/auth/passkey", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "challenge", targetType }),
    });

    if (!challengeRes.ok) {
      return {
        ok: false,
        message: "Impossible de contacter le serveur d'authentification.",
      };
    }

    const challengeData = (await challengeRes.json()) as {
      challengeB64: string;
      challengeToken: string;
    };

    let savedCredId: string | null = null;
    try {
      let storageKey = PASSKEY_PLAYER_CRED_KEY;
      if (targetType === "admin") {
        storageKey = PASSKEY_ADMIN_CRED_KEY;
      }
      savedCredId = window.localStorage.getItem(storageKey);
    } catch {
      savedCredId = null;
    }

    const allowCredentials: PublicKeyCredentialDescriptor[] = [];
    if (savedCredId !== null && savedCredId.trim().length > 6) {
      allowCredentials.push({
        type: "public-key",
        id: base64UrlToUint8Array(savedCredId.trim()).buffer as ArrayBuffer,
      });
    }

    const challengeBytes = base64UrlToUint8Array(challengeData.challengeB64);

    const assertion = (await navigator.credentials.get({
      publicKey: {
        challenge: challengeBytes.buffer as ArrayBuffer,
        rpId: window.location.hostname,
        allowCredentials,
        userVerification: "required",
        timeout: 60000,
      },
    })) as PublicKeyCredential | null;

    if (assertion === null) {
      return { ok: false, message: "Connexion Face ID annulée." };
    }

    const assertionResp =
      assertion.response as AuthenticatorAssertionResponse;
    const credentialId = arrayBufferToBase64Url(assertion.rawId);
    const clientDataJSONB64 = arrayBufferToBase64Url(
      assertionResp.clientDataJSON,
    );
    const authenticatorDataB64 = arrayBufferToBase64Url(
      assertionResp.authenticatorData,
    );
    const signatureB64 = arrayBufferToBase64Url(assertionResp.signature);

    const verifyRes = await fetch("/api/auth/passkey", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "authenticate",
        credentialId,
        challengeToken: challengeData.challengeToken,
        clientDataJSONB64,
        authenticatorDataB64,
        signatureB64,
      }),
    });

    const verifyJson = (await verifyRes.json().catch(() => null)) as {
      authenticated?: boolean;
      targetType?: "player" | "admin";
      error?: string;
    } | null;

    if (!verifyRes.ok || verifyJson?.authenticated !== true) {
      return {
        ok: false,
        message:
          verifyJson?.error ??
          "Aucune clé Face ID enregistrée sur cet appareil. Connecte-toi une fois avec ton mot de passe puis clique sur Activer Face ID.",
      };
    }

    try {
      let storageKey = PASSKEY_PLAYER_CRED_KEY;
      if (verifyJson.targetType === "admin") {
        storageKey = PASSKEY_ADMIN_CRED_KEY;
      }
      window.localStorage.setItem(storageKey, credentialId);
    } catch {
      // Ignore
    }

    window.dispatchEvent(new CustomEvent("coincheirb-club-account-changed"));

    return {
      ok: true,
      targetType: verifyJson.targetType,
      message: "Connecté avec Face ID !",
    };
  } catch {
    return {
      ok: false,
      message:
        "Face ID non activé sur cet appareil : connecte-toi d'abord avec ton pseudo et mot de passe, puis clique sur « Activer Face ID ».",
    };
  }
}

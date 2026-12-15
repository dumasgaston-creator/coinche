"use client";

import gsap from "gsap";
import { useGSAP } from "@gsap/react";
import { DrawSVGPlugin } from "gsap/DrawSVGPlugin";
import { Flip } from "gsap/Flip";
import { MotionPathPlugin } from "gsap/MotionPathPlugin";
import { SplitText } from "gsap/SplitText";

let pluginsRegistered = false;

// Enregistrement unique cote client (DrawSVG, Flip, MotionPath, SplitText, useGSAP)
export function ensureGsapPlugins(): void {
  if (pluginsRegistered || typeof window === "undefined") {
    return;
  }
  gsap.registerPlugin(useGSAP, DrawSVGPlugin, Flip, MotionPathPlugin, SplitText);
  pluginsRegistered = true;
}

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export { gsap, useGSAP, DrawSVGPlugin, Flip, MotionPathPlugin, SplitText };

import type { SwingMarks } from "../../domain/golf/swing";
import top from "../../assets/swing/top.webp";
import delivery from "../../assets/swing/delivery.webp";
import impact from "../../assets/swing/impact.webp";
import faceTop from "../../assets/swing/face-top.webp";
import faceDelivery from "../../assets/swing/face-delivery.webp";
import faceImpact from "../../assets/swing/face-impact.webp";
import proLine from "../../assets/swing/pro-line.mp4";
import proFace from "../../assets/swing/pro-face.mp4";
import proTop from "../../assets/swing/pro-top.mp4";

export type SwingClip = {
  file: File;
  marks: SwingMarks;
  duration: number;
  motion: number[];
  realTime: boolean;
  estimated: boolean;
  deliverySource?: "shaft" | "approximate" | "manual";
};

export const points = {
  start: {
    name: "Takeaway",
    mark: "Find the first move away from the ball.",
  },
  top: {
    name: "Top",
    mark: "Find the turn from backswing to downswing.",
  },
  delivery: {
    name: "Delivery",
    mark: "Choose the downswing frame with the shaft parallel to the ground.",
  },
  impact: {
    name: "Impact",
    mark: "Find the frame closest to club and ball contact.",
  },
};
export const proPoints = ["top", "delivery", "impact"] as const;
export type ProPoint = (typeof proPoints)[number];

export const references = {
  downLine: {
    name: "Down the line",
    player: "Dustin Johnson",
    shortName: "D. Johnson",
    author: "FOX Sports",
    source:
      "https://commons.wikimedia.org/wiki/File:History_Awaits_Dustin_Johnson_at_The_U.S._Open.webm",
    license: "CC BY 3.0",
    licenseUrl: "https://creativecommons.org/licenses/by/3.0/",
    line: "Hip line",
    top: {
      photo: top,
      alt: "Dustin Johnson near the top, hands above the trail shoulder.",
    },
    delivery: {
      photo: delivery,
      alt: "Dustin Johnson coming down with the grip near hip height.",
    },
    impact: {
      photo: impact,
      alt: "Dustin Johnson at the ball, seen from behind the target line.",
    },
  },
  faceOn: {
    name: "Face-on",
    player: "Suvichaya Vinijchaitham",
    shortName: "Suvichaya",
    author: "Hut2026",
    source:
      "https://commons.wikimedia.org/wiki/File:Suvichaya_Vinijchaitham_Golf_Swing_Slow_Mo_2026.webm",
    license: "CC0 1.0",
    licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/",
    line: "Ball line",
    top: {
      photo: faceTop,
      alt: "Suvichaya Vinijchaitham at the top of the backswing, seen face-on.",
    },
    delivery: {
      photo: faceDelivery,
      alt: "Suvichaya Vinijchaitham with the shaft near horizontal on the downswing, seen face-on.",
    },
    impact: {
      photo: faceImpact,
      alt: "Suvichaya Vinijchaitham at impact, seen face-on.",
    },
  },
};
export type SwingAngle = keyof typeof references;

// Milliseconds in the bundled, retimed edits. The broadcast joins the
// downswing at the top, so there is no takeaway to sync in that clip.
export const proFilms = {
  downLine: {
    credit: references.faceOn,
    src: proLine,
    marks: { start: 325, top: 1558, delivery: 1992, impact: 2083 },
    duration: 3333,
  },
  faceOn: {
    credit: references.faceOn,
    src: proFace,
    marks: { start: 175, top: 1908, delivery: 2316, impact: 2408 },
    duration: 3333,
  },
  transition: {
    credit: references.downLine,
    src: proTop,
    marks: { start: null, top: 108, delivery: 393, impact: 425 },
    duration: 1133,
  },
};
export type ProFilm = (typeof proFilms)[keyof typeof proFilms];

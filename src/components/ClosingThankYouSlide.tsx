import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { DECOR_FILES } from '../content/decor';
import { DecorSpaceStrip } from './Decor';
import type {
  FormattedFieldValue,
  SlideDefinition,
  SlideOverridePatch
} from '../types/survey';

const QUILL_SRC = '/assets/but-long-vu-vang.png';
const LAC_BIRD_SRC = '/assets/chim-lac-vang.png';
const QUILL_DISPLAY_W = 170;
const QUILL_DISPLAY_H = Math.round((900 / 228) * QUILL_DISPLAY_W); // 671px
const QUILL_BASE_TILT_DEG = -24;
const INK_POOL_SIZE = 6;

// Very stiff critically damped spring (time constant 40ms)
const SPRING_OMEGA = 2 / 0.04;

export const INVITE_DELAY = 0.15;
export const INVITE_DURATION = 0.5;
export const GROUP_DELAY = 0.2;
export const GROUP_DURATION = 0.5;

export interface ClosingSlideLiveStatus {
  role: 'projector' | 'console' | 'viewer';
  cloudsRunning: boolean;
  birdRunning: boolean;
  fps: number;
  ts: number;
  cloudsLoaded?: number;
  cloudsTotal?: number;
  cloudsVisible?: number;
}

interface CloudClusterSpec {
  id: string;
  src: string;
  laneIndex: number;
  width: number;
  aspect: number;
  topPx: number;
  laneMaxW: number;
  laneSpanPx: number;
  offsetPx: number;
  dir: 1 | -1;
  speedPx: number;
  opacity: number;
  opAmp: number;
  opPeriodSec: number;
  opPhaseRad: number;
  flip?: boolean;
}

interface SkyBirdSpec {
  id: string;
  width: number;
  height: number;
  dir: 1 | -1;
  baseY: number;
  speedPx: number;
  waveAmpPx: number;
  wavePeriodSec: number;
  wavePhaseRad: number;
  baseTiltDeg: number;
  arcTiltAmpDeg: number;
  opacity: number;
  firstDelaySec: number;
  restSec: number;
}

interface DustSpec {
  id: string;
  x: number;
  startY: number;
  size: number;
  durSec: number;
  phaseFrac: number;
  driftX: number;
  riseSpan: number;
  maxOpacity: number;
}

const FLANK_BIRD_W = 280;
const FLANK_BIRD_H = 165;
const FLANK_BIRD_TOP = 586; // 54.3% - 69.5% of 1080p stage
const FLANK_BIRD_LEFT_X = 170; // 170px from left edge (>= 120px), >= 165px from drum
const FLANK_BIRD_RIGHT_X = 1920 - FLANK_BIRD_LEFT_X - FLANK_BIRD_W; // 1470
const CLEAN_ZONE_PAD = 60;

interface RectBox {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

const BIRD_CLEAN_ZONES: RectBox[] = [
  {
    minX: FLANK_BIRD_LEFT_X - CLEAN_ZONE_PAD,
    maxX: FLANK_BIRD_LEFT_X + FLANK_BIRD_W + CLEAN_ZONE_PAD,
    minY: FLANK_BIRD_TOP - CLEAN_ZONE_PAD,
    maxY: FLANK_BIRD_TOP + FLANK_BIRD_H + CLEAN_ZONE_PAD
  },
  {
    minX: FLANK_BIRD_RIGHT_X - CLEAN_ZONE_PAD,
    maxX: FLANK_BIRD_RIGHT_X + FLANK_BIRD_W + CLEAN_ZONE_PAD,
    minY: FLANK_BIRD_TOP - CLEAN_ZONE_PAD,
    maxY: FLANK_BIRD_TOP + FLANK_BIRD_H + CLEAN_ZONE_PAD
  }
];

const TEXT_ZONE_BOX: RectBox = {
  minX: 480, // 25% of 1920
  maxX: 1440, // 75% of 1920
  minY: 65, // 6% of 1080
  maxY: 497 // 46% of 1080
};

function computeBirdProximityFactor(
  x: number,
  y: number,
  w: number,
  h: number,
  featherPx = 48
): number {
  let maxOverlap = 0;
  for (const z of BIRD_CLEAN_ZONES) {
    const gapX = Math.max(z.minX - (x + w), x - z.maxX, 0);
    const gapY = Math.max(z.minY - (y + h), y - z.maxY, 0);
    const dist = Math.hypot(gapX, gapY);
    const overlap = 1 - clamp(dist / featherPx, 0, 1);
    if (overlap > maxOverlap) maxOverlap = overlap;
  }
  return maxOverlap;
}

function computeTextZoneFactor(
  x: number,
  y: number,
  w: number,
  h: number,
  featherPx = 110
): number {
  const gapX = Math.max(TEXT_ZONE_BOX.minX - (x + w), x - TEXT_ZONE_BOX.maxX, 0);
  const gapY = Math.max(TEXT_ZONE_BOX.minY - (y + h), y - TEXT_ZONE_BOX.maxY, 0);
  const dist = Math.hypot(gapX, gapY);
  return 1 - clamp(dist / featherPx, 0, 1);
}

const CLOUD_FILTER = 'brightness(1.3) contrast(1.15)';

/**
 * 10 independent cloud clusters across 4 strictly separated lanes (using may-vang-1..8.png):
 * - Widths 300-510px, target opacities 0.35 (far), 0.45 (mid), 0.55 (near)
 * - Vertical gap between adjacent lanes >= 91px (Lane 1<=165, Lane 2: 256..430, Lane 3: 522..647, Lane 4: 812..1032)
 * - Horizontal gap between clouds on the same lane >= 340px, sharing laneSpanPx & dir/speedPx so they NEVER collide
 * - 5 moving right (+1), 5 moving left (-1); >= 8 clusters visible at t=0
 * - Text zone (x 25-75%, y 6-46%): opacity <= 0.18; around large flanking birds: smoothly dims to >= 0.15 (never 0)
 */
const CLOUD_CLUSTERS: CloudClusterSpec[] = [
  // Lane 1 (far: y = 18..165, dir +1 right, speed 14 px/s, opacity 0.35, laneMaxW 480, laneSpan 2400)
  {
    id: 'cl-1a',
    src: '/assets/may-vang-3.png',
    laneIndex: 1,
    width: 480,
    aspect: 150 / 698,
    topPx: 18,
    laneMaxW: 480,
    laneSpanPx: 2400,
    offsetPx: 540, // x = 60..540
    dir: 1,
    speedPx: 14.0,
    opacity: 0.35,
    opAmp: 0.035,
    opPeriodSec: 9.2,
    opPhaseRad: 0.4
  },
  {
    id: 'cl-1b',
    src: '/assets/may-vang-6.png',
    laneIndex: 1,
    width: 300,
    aspect: 273 / 558,
    topPx: 18,
    laneMaxW: 480,
    laneSpanPx: 2400,
    offsetPx: 1360, // x = 880..1180, gap 340px
    dir: 1,
    speedPx: 14.0,
    opacity: 0.35,
    opAmp: 0.035,
    opPeriodSec: 11.4,
    opPhaseRad: 2.1,
    flip: true
  },
  {
    id: 'cl-1c',
    src: '/assets/may-vang-7.png',
    laneIndex: 1,
    width: 310,
    aspect: 310 / 791,
    topPx: 18,
    laneMaxW: 480,
    laneSpanPx: 2400,
    offsetPx: 2000, // x = 1520..1830, gap 340px, wrap gap 630px
    dir: 1,
    speedPx: 14.0,
    opacity: 0.35,
    opAmp: 0.035,
    opPeriodSec: 13.0,
    opPhaseRad: 4.3
  },

  // Lane 2 (mid: y = 256..430, gap 91px from Lane 1, dir -1 left, speed 19.5 px/s, opacity 0.45)
  {
    id: 'cl-2a',
    src: '/assets/may-vang-4.png',
    laneIndex: 2,
    width: 310,
    aspect: 266 / 532,
    topPx: 256,
    laneMaxW: 310,
    laneSpanPx: 2230,
    offsetPx: 440, // x = 130..440
    dir: -1,
    speedPx: 19.5,
    opacity: 0.45,
    opAmp: 0.04,
    opPeriodSec: 10.6,
    opPhaseRad: 1.3
  },
  {
    id: 'cl-2b',
    src: '/assets/may-vang-1.png',
    laneIndex: 2,
    width: 300,
    aspect: 290 / 500,
    topPx: 256,
    laneMaxW: 310,
    laneSpanPx: 2230,
    offsetPx: 1640, // x = 1330..1630, gap 890px, wrap gap 730px
    dir: -1,
    speedPx: 19.5,
    opacity: 0.45,
    opAmp: 0.04,
    opPeriodSec: 12.2,
    opPhaseRad: 3.7,
    flip: true
  },

  // Lane 3 (mid: y = 522..647, gap 92px from Lane 2, dir +1 right, speed 25.5 px/s, opacity 0.45)
  {
    id: 'cl-3a',
    src: '/assets/may-vang-3.png',
    laneIndex: 3,
    width: 510,
    aspect: 150 / 698,
    topPx: 522,
    laneMaxW: 510,
    laneSpanPx: 2430,
    offsetPx: 580, // x = 70..580
    dir: 1,
    speedPx: 25.5,
    opacity: 0.45,
    opAmp: 0.04,
    opPeriodSec: 8.8,
    opPhaseRad: 0.9
  },
  {
    id: 'cl-3b',
    src: '/assets/may-vang-7.png',
    laneIndex: 3,
    width: 320,
    aspect: 310 / 791,
    topPx: 522,
    laneMaxW: 510,
    laneSpanPx: 2430,
    offsetPx: 1880, // x = 1370..1690, gap 790px, wrap gap 810px
    dir: 1,
    speedPx: 25.5,
    opacity: 0.45,
    opAmp: 0.04,
    opPeriodSec: 11.8,
    opPhaseRad: 2.9,
    flip: true
  },

  // Lane 4 (near low y = 75.2%-95.6%: 812..1032, gap 165px from Lane 3, dir -1 left, speed 32 px/s, opacity 0.55)
  {
    id: 'cl-4a',
    src: '/assets/may-vang-5.png',
    laneIndex: 4,
    width: 460,
    aspect: 288 / 602,
    topPx: 812,
    laneMaxW: 460,
    laneSpanPx: 2380,
    offsetPx: 540, // x = 80..540
    dir: -1,
    speedPx: 32.0,
    opacity: 0.55,
    opAmp: 0.04,
    opPeriodSec: 9.8,
    opPhaseRad: 1.7
  },
  {
    id: 'cl-4b',
    src: '/assets/may-vang-2.png',
    laneIndex: 4,
    width: 300,
    aspect: 366 / 510,
    topPx: 812,
    laneMaxW: 460,
    laneSpanPx: 2380,
    offsetPx: 1430, // x = 970..1270, gap 430px
    dir: -1,
    speedPx: 32.0,
    opacity: 0.55,
    opAmp: 0.04,
    opPeriodSec: 13.4,
    opPhaseRad: 4.1,
    flip: true
  },
  {
    id: 'cl-4c',
    src: '/assets/may-vang-8.png',
    laneIndex: 4,
    width: 320,
    aspect: 291 / 438,
    topPx: 812,
    laneMaxW: 460,
    laneSpanPx: 2380,
    offsetPx: 2160, // x = 1700..2020, gap 430px, wrap gap 440px
    dir: -1,
    speedPx: 32.0,
    opacity: 0.55,
    opAmp: 0.04,
    opPeriodSec: 10.2,
    opPhaseRad: 5.4
  }
];

// 3 small sky Lac birds (width 136-148px, opacity 0.60-0.66, 0.12 over text zone, non-sync curved paths)
const SKY_BIRDS: SkyBirdSpec[] = [
  {
    id: 'sb-a',
    width: 148,
    height: Math.round((277 / 470) * 148),
    dir: 1,
    baseY: Math.round(1080 * 0.14), // 151
    speedPx: 55,
    waveAmpPx: 16,
    wavePeriodSec: 3.4,
    wavePhaseRad: 0.2,
    baseTiltDeg: -5,
    arcTiltAmpDeg: 0,
    opacity: 0.66,
    firstDelaySec: 2,
    restSec: 5.4
  },
  {
    id: 'sb-b',
    width: 136,
    height: Math.round((277 / 470) * 136),
    dir: -1,
    baseY: Math.round(1080 * 0.3), // 324
    speedPx: 40,
    waveAmpPx: 12,
    wavePeriodSec: 4.3,
    wavePhaseRad: 1.6,
    baseTiltDeg: 4,
    arcTiltAmpDeg: 0,
    opacity: 0.6,
    firstDelaySec: 5,
    restSec: 6.6
  },
  {
    id: 'sb-c',
    width: 142,
    height: Math.round((277 / 470) * 142),
    dir: 1,
    baseY: Math.round(1080 * 0.22), // 238
    speedPx: 32,
    waveAmpPx: 24,
    wavePeriodSec: 7.0,
    wavePhaseRad: 2.8,
    baseTiltDeg: -2,
    arcTiltAmpDeg: 3,
    opacity: 0.64,
    firstDelaySec: 9,
    restSec: 9.6
  }
];

// 14 slow-rising golden dust motes (opacity <= 0.4, 20-30s)
const GOLDEN_DUST: DustSpec[] = [
  { id: 'd-01', x: 140, startY: 980, size: 3.5, durSec: 22, phaseFrac: 0.12, driftX: 22, riseSpan: 720, maxOpacity: 0.34 },
  { id: 'd-02', x: 265, startY: 1010, size: 3, durSec: 26, phaseFrac: 0.48, driftX: -18, riseSpan: 760, maxOpacity: 0.28 },
  { id: 'd-03', x: 390, startY: 960, size: 4, durSec: 24, phaseFrac: 0.78, driftX: 16, riseSpan: 690, maxOpacity: 0.36 },
  { id: 'd-04', x: 540, startY: 1020, size: 3, durSec: 28, phaseFrac: 0.31, driftX: -20, riseSpan: 740, maxOpacity: 0.30 },
  { id: 'd-05', x: 690, startY: 990, size: 3.5, durSec: 21, phaseFrac: 0.64, driftX: 24, riseSpan: 680, maxOpacity: 0.38 },
  { id: 'd-06', x: 830, startY: 970, size: 3, durSec: 27, phaseFrac: 0.08, driftX: -14, riseSpan: 640, maxOpacity: 0.32 },
  { id: 'd-07', x: 960, startY: 995, size: 4, durSec: 25, phaseFrac: 0.55, driftX: 14, riseSpan: 660, maxOpacity: 0.38 },
  { id: 'd-08', x: 1090, startY: 970, size: 3, durSec: 29, phaseFrac: 0.23, driftX: 16, riseSpan: 650, maxOpacity: 0.32 },
  { id: 'd-09', x: 1230, startY: 990, size: 3.5, durSec: 23, phaseFrac: 0.87, driftX: -22, riseSpan: 680, maxOpacity: 0.36 },
  { id: 'd-10', x: 1380, startY: 1020, size: 3, durSec: 26, phaseFrac: 0.41, driftX: 18, riseSpan: 740, maxOpacity: 0.30 },
  { id: 'd-11', x: 1530, startY: 960, size: 4, durSec: 22, phaseFrac: 0.71, driftX: -18, riseSpan: 700, maxOpacity: 0.35 },
  { id: 'd-12', x: 1655, startY: 1010, size: 3, durSec: 28, phaseFrac: 0.16, driftX: 20, riseSpan: 750, maxOpacity: 0.28 },
  { id: 'd-13', x: 1780, startY: 980, size: 3.5, durSec: 24, phaseFrac: 0.59, driftX: -24, riseSpan: 710, maxOpacity: 0.34 },
  { id: 'd-14', x: 1850, startY: 1000, size: 3, durSec: 30, phaseFrac: 0.92, driftX: 12, riseSpan: 720, maxOpacity: 0.29 }
];

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function easeInOutQuad(p: number): number {
  return p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
}

function easeInOutCubic(p: number): number {
  return p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
}

function easeOutCubic(p: number): number {
  return 1 - Math.pow(1 - p, 3);
}

function easeInOutSine(p: number): number {
  return -(Math.cos(Math.PI * p) - 1) / 2;
}

/** Closed-form critically damped spring integration */
function stepCriticallyDamped(
  cur: number,
  vel: number,
  target: number,
  dtSec: number,
  omega: number
): [number, number] {
  const x = cur - target;
  const e = Math.exp(-omega * dtSec);
  const newVel = (vel - (vel + omega * x) * omega * dtSec) * e;
  const newPos = target + (x + (vel + omega * x) * dtSec) * e;
  return [newPos, newVel];
}

function buildLineCostCurve(text: string): number[] {
  const chars = Array.from(text);
  const cum: number[] = [0];
  let total = 0;
  for (const ch of chars) {
    total += ch === ' ' ? 1.65 : 1.0;
    cum.push(total);
  }
  if (total <= 0) return [0, 1];
  return cum.map((v) => v / total);
}

function evalSpaceDeceleratedProgress(rawFrac: number, cumCost: number[]): number {
  const u = easeInOutSine(clamp(rawFrac, 0, 1));
  const n = cumCost.length - 1;
  if (n <= 0) return u;
  for (let i = 0; i < n; i++) {
    if (u <= cumCost[i + 1] || i === n - 1) {
      const span = Math.max(1e-6, cumCost[i + 1] - cumCost[i]);
      const local = clamp((u - cumCost[i]) / span, 0, 1);
      return (i + local) / n;
    }
  }
  return u;
}

interface LineInkProfile {
  spanLeft: number;
  boxLeft: number;
  boxRight: number;
  domBaselineY: number;
  samplesY: number[];
}

function measureLineInkProfileOnCanvas(
  textEl: HTMLElement | null,
  outerSpanEl: HTMLElement | null,
  text: string,
  stageRect: DOMRect,
  canvas: HTMLCanvasElement
): LineInkProfile {
  const scaleX = stageRect.width / 1920;
  const scaleY = stageRect.height / 1080;

  let boxLeft = 610;
  let boxRight = 1310;
  let boxTop = 58;
  let boxHeight = 234;

  if (textEl) {
    const r = textEl.getBoundingClientRect();
    if (Number.isFinite(r.left) && r.width > 0 && r.height > 0) {
      boxLeft = (r.left - stageRect.left) / scaleX;
      boxRight = (r.right - stageRect.left) / scaleX;
      boxTop = (r.top - stageRect.top) / scaleY;
      boxHeight = r.height / scaleY;
    }
  }

  let spanLeft = boxLeft - 44;
  if (outerSpanEl) {
    const sr = outerSpanEl.getBoundingClientRect();
    if (Number.isFinite(sr.left) && sr.width > 0) {
      spanLeft = (sr.left - stageRect.left) / scaleX;
    }
  }

  const fallbackBaselineY = boxTop + boxHeight * 0.67;
  const boxWidth = Math.max(40, boxRight - boxLeft);

  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || !textEl) {
    return {
      spanLeft,
      boxLeft,
      boxRight,
      domBaselineY: fallbackBaselineY,
      samplesY: [fallbackBaselineY, fallbackBaselineY]
    };
  }

  const cs = window.getComputedStyle(textEl);
  const fontSize = parseFloat(cs.fontSize) || 260;
  const fontSpec = `${cs.fontStyle || 'normal'} ${cs.fontWeight || '400'} ${fontSize}px ${
    cs.fontFamily || "'Great Vibes', 'Dancing Script', Georgia, cursive"
  }`;

  ctx.font = fontSpec;
  const ctxWithLS = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
  if ('letterSpacing' in ctxWithLS && cs.letterSpacing) {
    ctxWithLS.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
  }

  const metrics = ctx.measureText(text);
  const actualAscent = metrics.actualBoundingBoxAscent || fontSize * 0.74;
  const actualDescent = metrics.actualBoundingBoxDescent || fontSize * 0.28;
  const fontAscent = metrics.fontBoundingBoxAscent || actualAscent;
  const fontDescent = metrics.fontBoundingBoxDescent || actualDescent;

  const padX = 48;
  const advanceW = Math.max(boxWidth, metrics.width || boxWidth);
  const canvasW = Math.max(120, Math.ceil(advanceW + padX * 2));
  const baselineOffset = Math.ceil(Math.max(actualAscent, fontAscent) + 40);
  const canvasH = Math.max(120, Math.ceil(baselineOffset + Math.max(actualDescent, fontDescent) + 40));

  canvas.width = canvasW;
  canvas.height = canvasH;

  ctx.font = fontSpec;
  if ('letterSpacing' in ctxWithLS && cs.letterSpacing) {
    ctxWithLS.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
  }
  ctx.clearRect(0, 0, canvasW, canvasH);
  ctx.fillStyle = '#FFFFFF';
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillText(text, padX, baselineOffset);

  const fontTotalH = fontAscent + fontDescent;
  const computedBaseY =
    Number.isFinite(fontTotalH) && fontTotalH > 0
      ? boxTop + (boxHeight - fontTotalH) * 0.5 + fontAscent
      : fallbackBaselineY;
  const domBaselineY = Number.isFinite(computedBaseY) ? computedBaseY : fallbackBaselineY;

  const imgData = ctx.getImageData(0, 0, canvasW, canvasH).data;
  const colStep = 4;
  const textStartPx = Math.max(0, Math.floor(padX));
  const textEndPx = Math.min(canvasW - 1, Math.ceil(padX + (metrics.width || boxWidth)));

  const rawCentroids: number[] = [];
  for (let cx = textStartPx; cx <= textEndPx; cx += colStep) {
    let weightedY = 0;
    let totalAlpha = 0;
    const bandEnd = Math.min(canvasW - 1, cx + colStep - 1);
    for (let sx = cx; sx <= bandEnd; sx++) {
      for (let py = 0; py < canvasH; py++) {
        const alpha = imgData[(py * canvasW + sx) * 4 + 3];
        if (alpha > 20) {
          weightedY += py * alpha;
          totalAlpha += alpha;
        }
      }
    }
    if (totalAlpha > 0) {
      const canvasCentroidY = weightedY / totalAlpha;
      const stageY = domBaselineY + (canvasCentroidY - baselineOffset);
      rawCentroids.push(Number.isFinite(stageY) ? stageY : Number.NaN);
    } else {
      rawCentroids.push(Number.NaN);
    }
  }

  if (rawCentroids.length < 2) {
    return {
      spanLeft,
      boxLeft,
      boxRight,
      domBaselineY,
      samplesY: [domBaselineY, domBaselineY]
    };
  }

  const validIndices: number[] = [];
  for (let i = 0; i < rawCentroids.length; i++) {
    if (Number.isFinite(rawCentroids[i])) validIndices.push(i);
  }

  if (validIndices.length === 0) {
    return {
      spanLeft,
      boxLeft,
      boxRight,
      domBaselineY,
      samplesY: rawCentroids.map(() => domBaselineY)
    };
  }

  const filled = rawCentroids.slice();
  const firstValid = validIndices[0];
  for (let i = 0; i < firstValid; i++) filled[i] = filled[firstValid];
  const lastValid = validIndices[validIndices.length - 1];
  for (let i = lastValid + 1; i < filled.length; i++) filled[i] = filled[lastValid];
  for (let k = 0; k < validIndices.length - 1; k++) {
    const i0 = validIndices[k];
    const i1 = validIndices[k + 1];
    const y0 = filled[i0];
    const y1 = filled[i1];
    for (let i = i0 + 1; i < i1; i++) {
      const f = (i - i0) / (i1 - i0);
      filled[i] = y0 + (y1 - y0) * f;
    }
  }

  const halfWin = 5; // ~40px centered moving average
  const smoothed = new Array<number>(filled.length);
  for (let i = 0; i < filled.length; i++) {
    let sum = 0;
    let cnt = 0;
    const lo = Math.max(0, i - halfWin);
    const hi = Math.min(filled.length - 1, i + halfWin);
    for (let j = lo; j <= hi; j++) {
      if (Number.isFinite(filled[j])) {
        sum += filled[j];
        cnt += 1;
      }
    }
    smoothed[i] = cnt > 0 ? sum / cnt : domBaselineY;
  }

  return {
    spanLeft,
    boxLeft,
    boxRight,
    domBaselineY,
    samplesY: smoothed
  };
}

function lookupInkY(profile: LineInkProfile, stageX: number): number {
  const samples = profile.samplesY;
  if (!samples || samples.length === 0) return profile.domBaselineY;
  if (samples.length === 1) {
    return Number.isFinite(samples[0]) ? samples[0] : profile.domBaselineY;
  }
  const u = clamp(
    (stageX - profile.boxLeft) / Math.max(1, profile.boxRight - profile.boxLeft),
    0,
    1
  );
  const fIdx = u * (samples.length - 1);
  const i0 = Math.floor(fIdx);
  const i1 = Math.min(samples.length - 1, i0 + 1);
  const frac = fIdx - i0;
  const val = samples[i0] + (samples[i1] - samples[i0]) * frac;
  return Number.isFinite(val) ? val : profile.domBaselineY;
}

const EXIT_END_MS = 4340;
const LINE4_START_MS = EXIT_END_MS + Math.round(INVITE_DELAY * 1000);
const LINE4_END_MS = LINE4_START_MS + Math.round(INVITE_DURATION * 1000);
const LINE5_START_MS = LINE4_END_MS + Math.round(GROUP_DELAY * 1000);
const LINE5_END_MS = LINE5_START_MS + Math.round(GROUP_DURATION * 1000);

const QUILL_TIMELINE = {
  fadeInStartMs: 120,
  line1StartMs: 240,
  line1EndMs: 1640, // (1) 1.4s quill writing "Cảm ơn"
  line2StartMs: 1640, // (2) Line 2 fades + slides up 12px over 0.8s (while quill arcs down to flourish)
  line2EndMs: 2440,
  flourishStartMs: 2440, // (3) 1.0s stroke-dashoffset golden line
  flourishEndMs: 3440,
  exitStartMs: 3440,
  exitEndMs: EXIT_END_MS, // 0.9s quill fly-away
  line4StartMs: LINE4_START_MS, // (4) INVITE_DELAY after underline & quill exit -> INVITE_DURATION fade + 16px slide up
  line4EndMs: LINE4_END_MS,
  line5StartMs: LINE5_START_MS, // (5) GROUP_DELAY after Line 4 finishes -> GROUP_DURATION gentle fade in
  line5EndMs: LINE5_END_MS,
  totalEndMs: LINE5_END_MS
};

export const CLOSING_SEQUENCE_TOTAL_MS = QUILL_TIMELINE.totalEndMs;

const FallbackFeatherQuillSvg: React.FC = React.memo(() => (
  <svg
    viewBox="0 0 228 900"
    className="h-full w-full overflow-visible drop-shadow-[0_14px_22px_rgba(10,5,4,0.65)]"
    aria-hidden="true"
  >
    <defs>
      <linearGradient id="fallback-quill-vane" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#FFF0C2" />
        <stop offset="45%" stopColor="#D7A144" />
        <stop offset="100%" stopColor="#8C5E1A" />
      </linearGradient>
      <linearGradient id="fallback-quill-shaft" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#FFF6D8" />
        <stop offset="100%" stopColor="#B8832F" />
      </linearGradient>
    </defs>
    <path
      d="M 16 42 C 56 18, 128 84, 166 260 C 194 390, 200 560, 198 690 C 146 610, 96 485, 58 320 C 26 185, 8 88, 16 42 Z"
      fill="url(#fallback-quill-vane)"
      opacity="0.94"
    />
    <path
      d="M 28 60 C 78 240, 134 480, 196 780 L 210 848 L 220 895.5 L 194 854 L 180 784 C 122 500, 68 250, 28 60 Z"
      fill="url(#fallback-quill-shaft)"
    />
    <circle cx="220" cy="895.5" r="3" fill="#FFF7D6" />
  </svg>
));

const FallbackLacBirdSvg: React.FC = React.memo(() => (
  <svg viewBox="0 0 300 177" className="h-full w-full overflow-visible" aria-hidden="true">
    <defs>
      <linearGradient id="fallback-lac-bird" x1="0%" y1="50%" x2="100%" y2="50%">
        <stop offset="0%" stopColor="#A67428" />
        <stop offset="55%" stopColor="#DFAD52" />
        <stop offset="100%" stopColor="#FFF0C4" />
      </linearGradient>
    </defs>
    <path
      d="M 12 108 L 76 96 L 34 128 L 88 106 L 138 104 L 104 22 C 136 32, 162 56, 174 86 L 222 80 C 242 74, 266 78, 294 88 C 268 92, 248 94, 232 94 C 216 98, 198 104, 176 106 L 116 144 C 130 124, 134 114, 128 110 L 66 118 Z"
      fill="url(#fallback-lac-bird)"
    />
  </svg>
));

const FallbackDrumSvg: React.FC = React.memo(() => (
  <svg viewBox="0 0 1000 1000" className="h-full w-full" aria-hidden="true">
    <defs>
      <radialGradient id="fallback-drum-grad" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor="#F2CE7A" />
        <stop offset="58%" stopColor="#C8963E" />
        <stop offset="100%" stopColor="#7C5318" />
      </radialGradient>
    </defs>
    <circle cx="500" cy="500" r="490" fill="url(#fallback-drum-grad)" opacity="0.28" />
    <circle cx="500" cy="500" r="470" fill="none" stroke="#E8BE68" strokeWidth="10" />
    <circle cx="500" cy="500" r="370" fill="none" stroke="#D4A146" strokeWidth="6" strokeDasharray="18 14" />
    <circle cx="500" cy="500" r="240" fill="none" stroke="#E8BE68" strokeWidth="6" />
    <circle cx="500" cy="500" r="110" fill="none" stroke="#F4D584" strokeWidth="5" />
    <polygon
      points="500,360 526,458 624,432 544,500 624,568 526,542 500,640 474,542 376,568 456,500 376,432 474,458"
      fill="#F7DA8C"
      opacity="0.88"
    />
  </svg>
));

const FallbackCloudSvg: React.FC = React.memo(() => (
  <svg viewBox="0 0 400 160" className="h-full w-full overflow-visible" aria-hidden="true">
    <defs>
      <linearGradient id="fallback-cloud-gold" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#E0B866" />
        <stop offset="100%" stopColor="#C8963E" />
      </linearGradient>
    </defs>
    <path
      d="M 26 116 C 64 82, 128 62, 196 78 C 238 40, 314 44, 374 94 C 330 112, 260 122, 180 120 C 110 118, 64 128, 26 116 Z"
      fill="url(#fallback-cloud-gold)"
      fillOpacity="0.42"
      stroke="#E0B866"
      strokeWidth="3"
      strokeLinejoin="round"
    />
  </svg>
));

interface ClosingThankYouSlideProps {
  def: SlideDefinition;
  step: number;
  highlight: number;
  replaySeq?: number;
  viewerRole: 'projector' | 'console' | 'viewer';
  viewerStepByStep: boolean;
  viewerStaticPreview?: boolean;
  isEditing: boolean;
  prefersReducedMotion: boolean;
  isSlideDisabled: boolean;
  isActiveSlide?: boolean;
  smoothMode?: boolean;
  entranceDelayMs?: number;
  titleMaxLen: number;
  subtitleMaxLen: number;
  bottomLineMaxLen: number;
  footerLabelMaxLen: number;
  renderEditable: (
    fieldKey: string,
    value: string,
    maxLength: number,
    onCommit: (plain: string, fmt: FormattedFieldValue) => void,
    opts?: {
      dark?: boolean;
      singleLine?: boolean;
      allowFormat?: boolean;
      className?: string;
      placeholder?: string;
      ariaLabel?: string;
    }
  ) => React.ReactNode;
  commitField: (
    field: keyof SlideOverridePatch,
    plain: string,
    fmt: FormattedFieldValue
  ) => void;
}

interface SparkState {
  active: boolean;
  x: number;
  y: number;
  bornMs: number;
}

interface MeasuredStageData {
  line1: LineInkProfile;
  spanOffsetWidth: number;
  flourishLen: number;
  svgRectLocal: { left: number; top: number; width: number; height: number } | null;
  flourishPts: Array<{ x: number; y: number }>;
}

interface QuillAnimState {
  active: boolean;
  delayRemainingMs: number;
  elapsedMs: number;
  springX: number;
  springY: number;
  springVx: number;
  springVy: number;
  springAngle: number;
  springVAngle: number;
  prevTargetX: number;
  line1MaskMax: number;
  triggeredAfterLine1: boolean;
  completed: boolean;
}

export const ClosingThankYouSlide: React.FC<ClosingThankYouSlideProps> = ({
  def,
  step,
  highlight,
  replaySeq = 0,
  viewerRole,
  viewerStaticPreview = false,
  isEditing,
  prefersReducedMotion,
  isSlideDisabled,
  isActiveSlide = true,
  smoothMode = false,
  entranceDelayMs = 0,
  titleMaxLen,
  subtitleMaxLen,
  bottomLineMaxLen,
  footerLabelMaxLen,
  renderEditable,
  commitField
}) => {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const line1SpanRef = useRef<HTMLSpanElement | null>(null);
  const line1InkBoxRef = useRef<HTMLSpanElement | null>(null);
  const titleSheenWrapRef = useRef<HTMLSpanElement | null>(null);
  const titleSheenBarRef = useRef<HTMLSpanElement | null>(null);
  const line2WrapRef = useRef<HTMLDivElement | null>(null);
  const line4WrapRef = useRef<HTMLDivElement | null>(null);
  const line5WrapRef = useRef<HTMLDivElement | null>(null);
  const measureCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const cloudRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const dustRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const flankLeftBirdRef = useRef<HTMLDivElement | null>(null);
  const flankRightBirdRef = useRef<HTMLDivElement | null>(null);
  const skyBirdRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const drumSheenRef = useRef<HTMLDivElement | null>(null);
  const haloRef = useRef<HTMLDivElement | null>(null);
  const skyAccumMsRef = useRef<number>(0);

  const flourishSvgRef = useRef<SVGSVGElement | null>(null);
  const flourishPathRef = useRef<SVGPathElement | null>(null);
  const quillRef = useRef<HTMLDivElement | null>(null);
  const quillTiltRef = useRef<HTMLDivElement | null>(null);
  const sparkRefs = useRef<Array<HTMLDivElement | null>>([]);
  const sparkPoolRef = useRef<SparkState[]>(
    Array.from({ length: INK_POOL_SIZE }, () => ({ active: false, x: 0, y: 0, bornMs: 0 }))
  );
  const lastSparkSpawnMsRef = useRef<number>(-999);
  const sparkWriteIdxRef = useRef<number>(0);

  const measuredRef = useRef<MeasuredStageData>({
    line1: {
      spanLeft: 566,
      boxLeft: 610,
      boxRight: 1310,
      domBaselineY: 224,
      samplesY: [224, 224]
    },
    spanOffsetWidth: 900,
    flourishLen: 920,
    svgRectLocal: null,
    flourishPts: []
  });

  const quillAnimRef = useRef<QuillAnimState>({
    active: false,
    delayRemainingMs: 0,
    elapsedMs: 0,
    springX: 600,
    springY: 230,
    springVx: 0,
    springVy: 0,
    springAngle: QUILL_BASE_TILT_DEG,
    springVAngle: 0,
    prevTargetX: 600,
    line1MaskMax: -20,
    triggeredAfterLine1: false,
    completed: false
  });

  const [fontsLoaded, setFontsLoaded] = useState(false);
  const [sceneEntered, setSceneEntered] = useState(false);
  const [writingDone, setWritingDone] = useState(false);
  const [quillImgError, setQuillImgError] = useState(false);
  const [birdImgError, setBirdImgError] = useState(false);
  const [drumImgError, setDrumImgError] = useState(false);
  const [cloudImgErrors, setCloudImgErrors] = useState<Record<string, boolean>>({});
  const cloudLoadedIdsRef = useRef<Set<string>>(new Set());
  const [cloudsLoadedCount, setCloudsLoadedCount] = useState(0);
  const [isTabVisible, setIsTabVisible] = useState(() =>
    typeof document !== 'undefined' ? document.visibilityState !== 'hidden' : true
  );

  const maskSupported = useMemo(() => {
    if (typeof CSS === 'undefined' || typeof CSS.supports !== 'function') return true;
    return (
      CSS.supports('mask-image', 'linear-gradient(90deg, #000 0, transparent 10px)') ||
      CSS.supports('-webkit-mask-image', 'linear-gradient(90deg, #000 0, transparent 10px)')
    );
  }, []);

  const line1Text = (def.title || 'Cảm ơn').trim() || 'Cảm ơn';
  const line2Text =
    (def.subtitle || 'Thầy Cô và các bạn đã lắng nghe').trim() ||
    'Thầy Cô và các bạn đã lắng nghe';
  const inviteText =
    def.bottomLine ||
    'Rất mong nhận được những ý kiến đóng góp và trao đổi từ thầy cô cùng các bạn!';
  const footerText = def.footerLabel || 'Tiết Nói và Nghe – Ngữ văn 12 | Nhóm 1';

  const line1CostCurve = useMemo(() => buildLineCostCurve(line1Text), [line1Text]);

  const activeClouds = useMemo(
    () => (smoothMode ? CLOUD_CLUSTERS.filter((c) => c.laneIndex >= 2) : CLOUD_CLUSTERS),
    [smoothMode]
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVis = () => setIsTabVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const mountReplaySeqRef = useRef<number>(replaySeq);
  const lastReplaySeqRef = useRef<number>(replaySeq);
  useEffect(() => {
    if (replaySeq !== lastReplaySeqRef.current) {
      lastReplaySeqRef.current = replaySeq;
      setWritingDone(false);
      setSceneEntered(false);
      const raf = window.requestAnimationFrame(() => setSceneEntered(true));
      return () => window.cancelAnimationFrame(raf);
    }
    return undefined;
  }, [replaySeq]);

  useEffect(() => {
    if (highlight >= 1 || step >= 1) {
      setWritingDone(true);
    }
  }, [highlight, step]);

  const isViewerShare = viewerRole === 'viewer';
  const instantCompleted = Boolean(
    isSlideDisabled ||
      isEditing ||
      viewerStaticPreview ||
      isViewerShare ||
      writingDone ||
      highlight >= 1 ||
      step >= 1
  );
  const instantCompletedRef = useRef<boolean>(instantCompleted);
  instantCompletedRef.current = instantCompleted;

  // Entrance for drum, mountains, flanking birds
  useEffect(() => {
    if (isSlideDisabled || isEditing || viewerStaticPreview || isViewerShare) {
      setSceneEntered(true);
      return;
    }
    setSceneEntered(false);
    const delay = replaySeq === mountReplaySeqRef.current ? Math.max(0, entranceDelayMs) : 0;
    if (delay > 0) {
      const timer = window.setTimeout(() => setSceneEntered(true), delay);
      return () => window.clearTimeout(timer);
    }
    const raf = window.requestAnimationFrame(() => setSceneEntered(true));
    return () => window.cancelAnimationFrame(raf);
  }, [isSlideDisabled, isEditing, viewerStaticPreview, isViewerShare, replaySeq, entranceDelayMs]);

  useEffect(() => {
    let cancelled = false;
    if (typeof document !== 'undefined' && 'fonts' in document) {
      void document.fonts.ready.then(() => {
        if (!cancelled) setFontsLoaded(true);
      });
    } else {
      setFontsLoaded(true);
    }
    return () => {
      cancelled = true;
    };
  }, []);

  // Measure Line 1 canvas inkY[x] & pre-sample flourish geometry ONCE outside rAF loop
  const measureOnceInStageCoords = useCallback(() => {
    const stageEl = stageRef.current;
    if (!stageEl || typeof document === 'undefined') return;
    const stageRect = stageEl.getBoundingClientRect();
    if (!Number.isFinite(stageRect.width) || stageRect.width <= 0 || stageRect.height <= 0) return;

    if (!measureCanvasRef.current) {
      measureCanvasRef.current = document.createElement('canvas');
    }
    const canvas = measureCanvasRef.current;
    const scaleX = stageRect.width / 1920;
    const scaleY = stageRect.height / 1080;

    const line1 = measureLineInkProfileOnCanvas(
      line1InkBoxRef.current,
      line1SpanRef.current,
      line1Text,
      stageRect,
      canvas
    );
    const spanOffsetWidth = Math.max(1, line1SpanRef.current?.offsetWidth || 900);

    let flourishLen = 920;
    if (flourishPathRef.current) {
      try {
        const len = flourishPathRef.current.getTotalLength();
        if (Number.isFinite(len) && len > 0) flourishLen = len;
      } catch {
        flourishLen = 920;
      }
    }

    let svgRectLocal: MeasuredStageData['svgRectLocal'] = null;
    if (flourishSvgRef.current) {
      const sr = flourishSvgRef.current.getBoundingClientRect();
      if (Number.isFinite(sr.left) && sr.width > 0) {
        svgRectLocal = {
          left: (sr.left - stageRect.left) / scaleX,
          top: (sr.top - stageRect.top) / scaleY,
          width: sr.width / scaleX,
          height: sr.height / scaleY
        };
      }
    }

    // Pre-sample flourish path into 160 stage-coordinate points so rAF never calls getPointAtLength()
    const flourishPts: Array<{ x: number; y: number }> = [];
    if (flourishPathRef.current && svgRectLocal) {
      const samples = 160;
      for (let i = 0; i <= samples; i += 1) {
        try {
          const pt = flourishPathRef.current.getPointAtLength((flourishLen * i) / samples);
          const x = svgRectLocal.left + (pt.x / 960) * svgRectLocal.width;
          const y = svgRectLocal.top + (pt.y / 96) * svgRectLocal.height;
          if (Number.isFinite(x) && Number.isFinite(y)) {
            flourishPts.push({ x, y });
          }
        } catch {
          break;
        }
      }
    }

    measuredRef.current = {
      line1,
      spanOffsetWidth,
      flourishLen,
      svgRectLocal,
      flourishPts
    };
  }, [line1Text]);

  useLayoutEffect(() => {
    measureOnceInStageCoords();
    const stageEl = stageRef.current;
    let resizeTimer = 0;
    const scheduleMeasure = () => {
      if (resizeTimer) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        resizeTimer = 0;
        measureOnceInStageCoords();
      }, 150);
    };
    window.addEventListener('resize', scheduleMeasure);
    let obs: ResizeObserver | null = null;
    if (stageEl && typeof ResizeObserver !== 'undefined') {
      obs = new ResizeObserver(scheduleMeasure);
      obs.observe(stageEl);
    }
    return () => {
      if (resizeTimer) window.clearTimeout(resizeTimer);
      window.removeEventListener('resize', scheduleMeasure);
      obs?.disconnect();
    };
  }, [fontsLoaded, measureOnceInStageCoords]);

  const setLineRevealStyle = useCallback(
    (el: HTMLSpanElement | null, revealPx: number | 'all' | 'none') => {
      if (!el) return;
      if (revealPx === 'all') {
        el.style.opacity = '1';
        el.style.maskImage = 'none';
        el.style.webkitMaskImage = 'none';
        el.style.clipPath = 'none';
        return;
      }
      if (revealPx === 'none') {
        el.style.opacity = '1';
        if (maskSupported) {
          const rule =
            'linear-gradient(90deg, #000 0, #000 calc(var(--x, -40px) - 24px), transparent var(--x, -40px))';
          el.style.maskImage = rule;
          el.style.webkitMaskImage = rule;
          el.style.setProperty('--x', '-40px');
        } else {
          el.style.clipPath = 'inset(-20% 100% -20% 0%)';
        }
        return;
      }

      const px = Math.max(-20, revealPx);
      if (maskSupported) {
        const rule =
          'linear-gradient(90deg, #000 0, #000 calc(var(--x, -40px) - 24px), transparent var(--x, -40px))';
        if (el.style.maskImage !== rule) {
          el.style.maskImage = rule;
          el.style.webkitMaskImage = rule;
        }
        el.style.setProperty('--x', `${px.toFixed(1)}px`);
      } else {
        const w = Math.max(1, measuredRef.current.spanOffsetWidth || 900);
        const rightPct = clamp(100 - (px / w) * 100, -10, 100);
        el.style.clipPath = `inset(-20% ${rightPct.toFixed(2)}% -20% -5%)`;
      }
    },
    [maskSupported]
  );

  const applyCompletedVisualState = useCallback(() => {
    setLineRevealStyle(line1SpanRef.current, 'all');
    if (titleSheenWrapRef.current) {
      titleSheenWrapRef.current.style.display = 'none';
    }
    if (titleSheenBarRef.current) {
      titleSheenBarRef.current.classList.remove('animate-closing-title-sheen');
    }
    if (line2WrapRef.current) {
      line2WrapRef.current.style.transition = 'none';
      line2WrapRef.current.style.opacity = '1';
      line2WrapRef.current.style.transform = 'translate3d(0, 0, 0)';
    }
    if (flourishPathRef.current) {
      const len = measuredRef.current.flourishLen || 920;
      flourishPathRef.current.style.strokeDasharray = `${len}`;
      flourishPathRef.current.style.strokeDashoffset = '0';
      flourishPathRef.current.style.opacity = '1';
    }
    if (line4WrapRef.current) {
      line4WrapRef.current.style.opacity = '1';
      line4WrapRef.current.style.transform = 'translate3d(0, 0, 0)';
    }
    if (line5WrapRef.current) {
      line5WrapRef.current.style.opacity = '0.85';
    }
    if (quillRef.current) {
      quillRef.current.style.opacity = '0';
    }
    for (let i = 0; i < INK_POOL_SIZE; i++) {
      sparkPoolRef.current[i].active = false;
      const spEl = sparkRefs.current[i];
      if (spEl) spEl.style.opacity = '0';
    }
  }, [setLineRevealStyle]);

  // Reset or apply completed DOM state outside rAF whenever instantCompleted / replaySeq changes
  useEffect(() => {
    if (instantCompleted) {
      quillAnimRef.current.active = false;
      quillAnimRef.current.completed = true;
      applyCompletedVisualState();
      return;
    }

    setLineRevealStyle(line1SpanRef.current, 'none');
    if (titleSheenWrapRef.current) {
      titleSheenWrapRef.current.style.display = 'none';
    }
    if (titleSheenBarRef.current) {
      titleSheenBarRef.current.classList.remove('animate-closing-title-sheen');
    }
    if (line2WrapRef.current) {
      line2WrapRef.current.style.transition =
        'opacity 0.8s cubic-bezier(0.22, 1, 0.36, 1), transform 0.8s cubic-bezier(0.22, 1, 0.36, 1)';
      line2WrapRef.current.style.opacity = '0';
      line2WrapRef.current.style.transform = 'translate3d(0, 12px, 0)';
    }
    if (line4WrapRef.current) {
      line4WrapRef.current.style.opacity = '0';
      line4WrapRef.current.style.transform = prefersReducedMotion
        ? 'translate3d(0, 0, 0)'
        : 'translate3d(0, 16px, 0)';
    }
    if (line5WrapRef.current) {
      line5WrapRef.current.style.opacity = '0';
    }
    if (flourishPathRef.current) {
      const len = measuredRef.current.flourishLen || 920;
      flourishPathRef.current.style.strokeDasharray = `${len}`;
      flourishPathRef.current.style.strokeDashoffset = `${len}`;
      flourishPathRef.current.style.opacity = '1';
    }
    if (quillRef.current) {
      quillRef.current.style.opacity = '0';
    }
    for (let i = 0; i < INK_POOL_SIZE; i++) {
      sparkPoolRef.current[i].active = false;
      const spEl = sparkRefs.current[i];
      if (spEl) spEl.style.opacity = '0';
    }
    lastSparkSpawnMsRef.current = -999;

    measureOnceInStageCoords();
    const mInit = measuredRef.current;
    const initX = mInit.line1.boxLeft;
    const initY = lookupInkY(mInit.line1, initX) + 14;
    const startX = initX - 10;
    const startY = initY - (prefersReducedMotion ? 0 : 8);

    quillAnimRef.current = {
      active: true,
      delayRemainingMs: replaySeq === mountReplaySeqRef.current ? Math.max(0, entranceDelayMs) : 0,
      elapsedMs: 0,
      springX: startX,
      springY: startY,
      springVx: 0,
      springVy: 0,
      springAngle: QUILL_BASE_TILT_DEG,
      springVAngle: 0,
      prevTargetX: startX,
      line1MaskMax: -20,
      triggeredAfterLine1: false,
      completed: false
    };
  }, [
    instantCompleted,
    prefersReducedMotion,
    measureOnceInStageCoords,
    setLineRevealStyle,
    applyCompletedVisualState,
    replaySeq,
    entranceDelayMs
  ]);

  // =========================================================================
  // ONE UNIFIED rAF LOOP (1920x1080):
  // Drives scenic background (dust/clouds/halo/sheen/birds) + quill writing sequence
  // Zero setState inside rAF, zero layout reads inside rAF, paused when inactive or tab hidden.
  // =========================================================================
  const skyActive = isActiveSlide && !isSlideDisabled && !viewerStaticPreview && !isEditing && isTabVisible;

  useEffect(() => {
    let statusChannel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        statusChannel = new BroadcastChannel('closing-slide-status');
      }
    } catch {
      statusChannel = null;
    }

    const publishStatus = (detail: ClosingSlideLiveStatus) => {
      try {
        window.dispatchEvent(new CustomEvent('closing-slide-status', { detail }));
      } catch {
        // ignore
      }
      try {
        statusChannel?.postMessage(detail);
      } catch {
        // ignore
      }
    };

    if (!skyActive) {
      if (isActiveSlide && !viewerStaticPreview) {
        publishStatus({
          role: viewerRole,
          cloudsRunning: false,
          birdRunning: false,
          fps: 0,
          ts: Date.now(),
          cloudsLoaded: cloudLoadedIdsRef.current.size,
          cloudsTotal: activeClouds.length,
          cloudsVisible: 0
        });
      }
      return () => {
        try {
          statusChannel?.close();
        } catch {
          // ignore
        }
      };
    }

    let rafId = 0;
    let cancelled = false;
    const mountNow = performance.now();
    let prevNow = mountNow;
    let fpsWinStart = mountNow;
    let fpsFrames = 0;
    let currentFps = 60;
    let lastStatusEmit = mountNow - 400;
    const speedFactor = prefersReducedMotion ? 1 / 1.5 : 1;

    const spawnSpark = (x: number, y: number, elapsedMs: number) => {
      if (prefersReducedMotion) return;
      const idx = sparkWriteIdxRef.current % INK_POOL_SIZE;
      sparkWriteIdxRef.current += 1;
      sparkPoolRef.current[idx] = { active: true, x, y, bornMs: elapsedMs };
      lastSparkSpawnMsRef.current = elapsedMs;
    };

    const getFlourishStagePt = (progress: number): { x: number; y: number } => {
      const pts = measuredRef.current.flourishPts;
      if (pts.length >= 2) {
        const u = clamp(progress, 0, 1) * (pts.length - 1);
        const i0 = Math.floor(u);
        const i1 = Math.min(pts.length - 1, i0 + 1);
        const frac = u - i0;
        return {
          x: pts[i0].x + (pts[i1].x - pts[i0].x) * frac,
          y: pts[i0].y + (pts[i1].y - pts[i0].y) * frac
        };
      }
      return { x: 510 + 900 * progress, y: 420 + Math.sin(progress * Math.PI * 2) * 8 };
    };

    const tickAll = (now: number) => {
      if (cancelled) return;
      const dtMs = clamp(now - prevNow, 0, 64);
      prevNow = now;
      skyAccumMsRef.current += dtMs;
      const tSec = skyAccumMsRef.current / 1000;
      const effSec = tSec * speedFactor;

      // FPS window measurement
      fpsFrames += 1;
      const winElapsed = now - fpsWinStart;
      if (winElapsed >= 450) {
        currentFps = Math.max(1, Math.round((fpsFrames * 1000) / winElapsed));
        fpsFrames = 0;
        fpsWinStart = now;
      }

      // 1. Slow rising golden dust (omitted in smoothMode; zero box-shadow)
      if (!smoothMode) {
        for (const d of GOLDEN_DUST) {
          const el = dustRefs.current[d.id];
          if (!el) continue;
          const p = (d.phaseFrac + effSec / d.durSec) % 1;
          const dx = Math.sin(p * Math.PI * 2) * d.driftX;
          const dy = -p * d.riseSpan;
          const fade = p < 0.18 ? p / 0.18 : p > 0.8 ? (1 - p) / 0.2 : 1;
          const nearBird = computeBirdProximityFactor(d.x + dx, d.startY + dy, d.size, d.size, 32);
          el.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
          el.style.opacity = (d.maxOpacity * fade * (1 - nearBird * 0.75)).toFixed(3);
        }
      }

      // 2. Lane-separated clouds (laneIndex 1 omitted in smoothMode)
      let visibleCloudCount = 0;
      for (const c of activeClouds) {
        const el = cloudRefs.current[c.id];
        if (!el) continue;
        const travel = (c.offsetPx + c.dir * c.speedPx * effSec) % c.laneSpanPx;
        const wrapped = travel < 0 ? travel + c.laneSpanPx : travel;
        const x = -c.laneMaxW + wrapped;
        const edgeFade = clamp((x + c.width) / 160, 0, 1) * clamp((1920 - x) / 160, 0, 1);
        const opDelta = prefersReducedMotion
          ? 0
          : c.opAmp * Math.sin((2 * Math.PI * effSec) / c.opPeriodSec + c.opPhaseRad);
        const cloudH = Math.round(c.width * c.aspect);
        const nearBird = computeBirdProximityFactor(x, c.topPx, c.width, cloudH, 48);
        const inTextZone = computeTextZoneFactor(x, c.topPx, c.width, cloudH, 110);
        const baseOp = clamp(c.opacity + opDelta, 0.31, 0.59);
        const textCappedOp = baseOp * (1 - inTextZone) + Math.min(baseOp, 0.18) * inTextZone;
        const birdSoftOp =
          textCappedOp * (1 - nearBird) + Math.max(0.15, textCappedOp * 0.45) * nearBird;
        const finalOp = birdSoftOp * edgeFade;
        if (x + c.width > 0 && x < 1920 && finalOp > 0.02) {
          visibleCloudCount += 1;
        }
        el.style.transform = `translate3d(${x.toFixed(1)}px, 0, 0)`;
        el.style.opacity = finalOp.toFixed(3);
      }

      // 3. Drum radial halo breath (0.5 <-> 0.8 over 7s) + 9s diagonal sheen across circular drum
      if (haloRef.current) {
        const hOp = 0.65 + 0.15 * Math.sin((2 * Math.PI * effSec) / 7);
        haloRef.current.style.opacity = hOp.toFixed(3);
      }
      if (drumSheenRef.current) {
        const sheenCycle = effSec % 9;
        if (sheenCycle <= 2.2) {
          const sp = easeInOutSine(sheenCycle / 2.2);
          const sweepX = -115 + sp * 230;
          const sheenOp = Math.sin(sp * Math.PI) * 0.34;
          drumSheenRef.current.style.transform = `translate3d(${sweepX.toFixed(1)}%, 0, 0)`;
          drumSheenRef.current.style.opacity = sheenOp.toFixed(3);
        } else {
          drumSheenRef.current.style.opacity = '0';
        }
      }

      // 4. Two symmetric flanking large Lac birds (±6px vertical, ±3deg tilt, 4s cycle, out of phase)
      const leftPhase = (2 * Math.PI * effSec) / 4;
      const rightPhase = leftPhase + Math.PI * 0.85;
      if (flankLeftBirdRef.current) {
        const yL = prefersReducedMotion ? 0 : 6 * Math.sin(leftPhase);
        const rotL = prefersReducedMotion ? 0 : 3 * Math.cos(leftPhase);
        flankLeftBirdRef.current.style.transform = `translate3d(0, ${yL.toFixed(2)}px, 0) rotate(${rotL.toFixed(2)}deg)`;
      }
      if (flankRightBirdRef.current) {
        const yR = prefersReducedMotion ? 0 : 6 * Math.sin(rightPhase);
        const rotR = prefersReducedMotion ? 0 : -3 * Math.cos(rightPhase);
        flankRightBirdRef.current.style.transform = `translate3d(0, ${yR.toFixed(2)}px, 0) rotate(${rotR.toFixed(2)}deg)`;
      }

      // 5. Three independent small sky Lac birds (non-sync staggered flights, curved trajectories, 0.12 over text zone)
      let anySkyBirdActive = false;
      for (const b of SKY_BIRDS) {
        const el = skyBirdRefs.current[b.id];
        if (!el) continue;
        const startX = b.dir === 1 ? -b.width - 20 : 1920 + 20;
        const endX = b.dir === 1 ? 1920 + 20 : -b.width - 20;
        const span = Math.abs(endX - startX);
        const crossDur = span / b.speedPx;
        const totalCycle = crossDur + b.restSec;

        if (effSec < b.firstDelaySec) {
          el.style.opacity = '0';
          el.style.transform = `translate3d(${startX.toFixed(1)}px, ${b.baseY.toFixed(1)}px, 0) rotate(${b.baseTiltDeg}deg)`;
          continue;
        }

        const localT = (effSec - b.firstDelaySec) % totalCycle;
        if (localT > crossDur) {
          el.style.opacity = '0';
          continue;
        }

        anySkyBirdActive = true;
        const p = localT / crossDur;
        const x = startX + b.dir * p * span;
        const waveArg = (2 * Math.PI * effSec) / b.wavePeriodSec + b.wavePhaseRad;
        const y = b.baseY + b.waveAmpPx * Math.sin(waveArg);
        const tilt =
          b.baseTiltDeg +
          (b.arcTiltAmpDeg !== 0 ? b.arcTiltAmpDeg * Math.cos(waveArg) : 0);

        const edgeFade = clamp((x + b.width) / 160, 0, 1) * clamp((1920 - x) / 160, 0, 1);
        const inTextZone = computeTextZoneFactor(x, y, b.width, b.height, 110);
        const op = (b.opacity * (1 - inTextZone) + 0.12 * inTextZone) * edgeFade;

        el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) rotate(${tilt.toFixed(2)}deg)`;
        el.style.opacity = op.toFixed(3);
      }

      // 6. Quill handwriting timeline (inside same single rAF loop, zero setState per frame)
      const q = quillAnimRef.current;
      if (q.active && !q.completed && !instantCompletedRef.current) {
        if (q.delayRemainingMs > 0) {
          q.delayRemainingMs = Math.max(0, q.delayRemainingMs - dtMs);
        } else {
          q.elapsedMs += dtMs;
          const t = q.elapsedMs;
          const dtSec = clamp(dtMs / 1000, 0.001, 0.035);
          const tSecQuill = t / 1000;
          const m = measuredRef.current;

          let targetX = m.line1.boxLeft;
          let targetY = lookupInkY(m.line1, targetX) + 14;
          let targetAngle = QUILL_BASE_TILT_DEG;
          let targetOpacity = 0;
          let writingLine1 = false;
          let activeInkOnPaper = false;

          if (t >= QUILL_TIMELINE.fadeInStartMs && t < QUILL_TIMELINE.line1StartMs) {
            const ap = clamp(
              (t - QUILL_TIMELINE.fadeInStartMs) /
                Math.max(1, QUILL_TIMELINE.line1StartMs - QUILL_TIMELINE.fadeInStartMs),
              0,
              1
            );
            targetX = m.line1.boxLeft - 10 * (1 - ap);
            targetY =
              lookupInkY(m.line1, m.line1.boxLeft) + 14 - (prefersReducedMotion ? 0 : 8 * (1 - ap));
            targetOpacity = ap;
          } else if (t >= QUILL_TIMELINE.line1StartMs && t <= QUILL_TIMELINE.line1EndMs) {
            writingLine1 = true;
            targetOpacity = 1;
            const rawFrac = clamp(
              (t - QUILL_TIMELINE.line1StartMs) /
                Math.max(1, QUILL_TIMELINE.line1EndMs - QUILL_TIMELINE.line1StartMs),
              0,
              1
            );
            const p = evalSpaceDeceleratedProgress(rawFrac, line1CostCurve);
            targetX = m.line1.boxLeft + p * (m.line1.boxRight - m.line1.boxLeft);
            const inkY = lookupInkY(m.line1, targetX);
            const osc = prefersReducedMotion ? 0 : 5 * Math.sin(2 * Math.PI * 2.2 * tSecQuill);
            targetY = inkY + 14 - osc;
            const rawVx = (targetX - q.prevTargetX) / dtSec;
            const velTilt = clamp((rawVx / 900) * 5, -5, 5);
            targetAngle = QUILL_BASE_TILT_DEG + (prefersReducedMotion ? 0 : velTilt);
            activeInkOnPaper = p > 0.01 && p < 0.99;
          } else if (t > QUILL_TIMELINE.line1EndMs && t < QUILL_TIMELINE.flourishStartMs) {
            if (!q.triggeredAfterLine1) {
              q.triggeredAfterLine1 = true;
              if (titleSheenWrapRef.current) {
                titleSheenWrapRef.current.style.display = 'block';
              }
              if (titleSheenBarRef.current) {
                titleSheenBarRef.current.classList.add('animate-closing-title-sheen');
              }
              if (line2WrapRef.current) {
                line2WrapRef.current.style.opacity = '1';
                line2WrapRef.current.style.transform = 'translate3d(0, 0, 0)';
              }
            }
            targetOpacity = 1;
            const jp = clamp(
              (t - QUILL_TIMELINE.line2StartMs) /
                Math.max(1, QUILL_TIMELINE.line2EndMs - QUILL_TIMELINE.line2StartMs),
              0,
              1
            );
            const ease = easeInOutCubic(jp);
            const x0 = m.line1.boxRight;
            const y0 = lookupInkY(m.line1, x0) + 14;
            const fStart = getFlourishStagePt(0);
            const ctrlX = (x0 + fStart.x) * 0.5 + 90;
            const ctrlY = (y0 + fStart.y) * 0.5 - (prefersReducedMotion ? 16 : 65);
            const inv = 1 - ease;
            targetX = inv * inv * x0 + 2 * inv * ease * ctrlX + ease * ease * fStart.x;
            targetY = inv * inv * y0 + 2 * inv * ease * ctrlY + ease * ease * fStart.y;
            const rawVx = (targetX - q.prevTargetX) / dtSec;
            targetAngle =
              QUILL_BASE_TILT_DEG + (prefersReducedMotion ? 0 : clamp((rawVx / 1400) * 5, -5, 5));
          } else if (t >= QUILL_TIMELINE.flourishStartMs && t <= QUILL_TIMELINE.flourishEndMs) {
            if (!q.triggeredAfterLine1) {
              q.triggeredAfterLine1 = true;
              if (titleSheenWrapRef.current) {
                titleSheenWrapRef.current.style.display = 'block';
              }
              if (titleSheenBarRef.current) {
                titleSheenBarRef.current.classList.add('animate-closing-title-sheen');
              }
              if (line2WrapRef.current) {
                line2WrapRef.current.style.opacity = '1';
                line2WrapRef.current.style.transform = 'translate3d(0, 0, 0)';
              }
            }
            targetOpacity = 1;
            const fp = clamp(
              (t - QUILL_TIMELINE.flourishStartMs) /
                Math.max(1, QUILL_TIMELINE.flourishEndMs - QUILL_TIMELINE.flourishStartMs),
              0,
              1
            );
            const easeP = easeInOutSine(fp);
            if (flourishPathRef.current) {
              const len = m.flourishLen || 920;
              flourishPathRef.current.style.strokeDashoffset = `${(len * (1 - easeP)).toFixed(2)}`;
            }
            const fPt = getFlourishStagePt(easeP);
            targetX = fPt.x;
            targetY = fPt.y;
            const rawVx = (targetX - q.prevTargetX) / dtSec;
            targetAngle =
              QUILL_BASE_TILT_DEG + (prefersReducedMotion ? 0 : clamp((rawVx / 1000) * 5, -5, 5));
            activeInkOnPaper = fp > 0.02 && fp < 0.96;
          } else if (t > QUILL_TIMELINE.flourishEndMs) {
            if (flourishPathRef.current) {
              flourishPathRef.current.style.strokeDashoffset = '0';
            }
            const ep = clamp(
              (t - QUILL_TIMELINE.exitStartMs) /
                Math.max(1, QUILL_TIMELINE.exitEndMs - QUILL_TIMELINE.exitStartMs),
              0,
              1
            );
            const ease = easeInOutQuad(ep);
            const p0 = getFlourishStagePt(1);
            const p1 = { x: p0.x + 110, y: p0.y - 90 };
            const p2 = { x: p0.x + 205, y: p0.y - 160 };
            const inv = 1 - ease;
            targetX = inv * inv * p0.x + 2 * inv * ease * p1.x + ease * ease * p2.x;
            targetY = inv * inv * p0.y + 2 * inv * ease * p1.y + ease * ease * p2.y;
            targetAngle = QUILL_BASE_TILT_DEG + (prefersReducedMotion ? 0 : 12 * ease);
            targetOpacity = t >= QUILL_TIMELINE.exitEndMs ? 0 : 1 - ep;
          }

          if (line4WrapRef.current) {
            if (t < QUILL_TIMELINE.line4StartMs) {
              line4WrapRef.current.style.opacity = '0';
              line4WrapRef.current.style.transform = prefersReducedMotion
                ? 'translate3d(0, 0, 0)'
                : 'translate3d(0, 16px, 0)';
            } else {
              const p4 = clamp(
                (t - QUILL_TIMELINE.line4StartMs) /
                  Math.max(1, QUILL_TIMELINE.line4EndMs - QUILL_TIMELINE.line4StartMs),
                0,
                1
              );
              const ease4 = easeOutCubic(p4);
              const y4 = prefersReducedMotion ? 0 : 16 * (1 - ease4);
              line4WrapRef.current.style.opacity = ease4.toFixed(3);
              line4WrapRef.current.style.transform = `translate3d(0, ${y4.toFixed(2)}px, 0)`;
            }
          }

          if (line5WrapRef.current) {
            if (t < QUILL_TIMELINE.line5StartMs) {
              line5WrapRef.current.style.opacity = '0';
            } else {
              const p5 = clamp(
                (t - QUILL_TIMELINE.line5StartMs) /
                  Math.max(1, QUILL_TIMELINE.line5EndMs - QUILL_TIMELINE.line5StartMs),
                0,
                1
              );
              const ease5 = easeInOutSine(p5);
              line5WrapRef.current.style.opacity = (0.85 * ease5).toFixed(3);
            }
          }

          const rawVxFrame = (targetX - q.prevTargetX) / dtSec;
          q.prevTargetX = targetX;

          if (t < QUILL_TIMELINE.fadeInStartMs) {
            q.springX = targetX;
            q.springY = targetY;
            q.springAngle = targetAngle;
          } else {
            const leadTargetX = writingLine1 ? targetX + clamp(rawVxFrame * 0.028, 0, 26) : targetX;
            [q.springX, q.springVx] = stepCriticallyDamped(q.springX, q.springVx, leadTargetX, dtSec, SPRING_OMEGA);
            if (writingLine1) {
              q.springX = clamp(q.springX, targetX - 10, targetX + 10);
            }
            [q.springY, q.springVy] = stepCriticallyDamped(q.springY, q.springVy, targetY, dtSec, SPRING_OMEGA);
            [q.springAngle, q.springVAngle] = stepCriticallyDamped(
              q.springAngle,
              q.springVAngle,
              targetAngle,
              dtSec,
              SPRING_OMEGA
            );
          }

          if (writingLine1) {
            const localReveal = q.springX - m.line1.spanLeft;
            q.line1MaskMax = Math.max(q.line1MaskMax, localReveal);
            setLineRevealStyle(line1SpanRef.current, q.line1MaskMax);
          } else if (t > QUILL_TIMELINE.line1EndMs) {
            setLineRevealStyle(line1SpanRef.current, 'all');
          }

          if (quillRef.current) {
            quillRef.current.style.opacity = `${clamp(targetOpacity, 0, 1).toFixed(3)}`;
            quillRef.current.style.transform = `translate3d(${q.springX.toFixed(2)}px, ${q.springY.toFixed(2)}px, 0)`;
          }
          if (quillTiltRef.current) {
            quillTiltRef.current.style.transform = `translate(-96.4%, -99.5%) rotate(${q.springAngle.toFixed(2)}deg)`;
          }

          if (activeInkOnPaper && t - lastSparkSpawnMsRef.current >= 78) {
            spawnSpark(q.springX, q.springY, t);
          }

          let anySparkAlive = false;
          for (let i = 0; i < INK_POOL_SIZE; i++) {
            const sp = sparkPoolRef.current[i];
            const spEl = sparkRefs.current[i];
            if (!spEl) continue;
            if (!sp.active) {
              spEl.style.opacity = '0';
              continue;
            }
            const age = t - sp.bornMs;
            if (age >= 450 || age < 0) {
              sp.active = false;
              spEl.style.opacity = '0';
            } else {
              anySparkAlive = true;
              const life = age / 450;
              const op = (1 - life) * 0.78;
              const sc = 1 - life * 0.6;
              spEl.style.opacity = op.toFixed(3);
              spEl.style.transform = `translate3d(${(sp.x - 7).toFixed(1)}px, ${(sp.y - 7).toFixed(1)}px, 0) scale(${sc.toFixed(3)})`;
            }
          }

          if (t >= QUILL_TIMELINE.totalEndMs && !anySparkAlive) {
            q.completed = true;
            q.active = false;
            applyCompletedVisualState();
            setWritingDone(true);
          }
        }
      }

      if (now - lastStatusEmit >= 450) {
        lastStatusEmit = now;
        publishStatus({
          role: viewerRole,
          cloudsRunning: true,
          birdRunning: anySkyBirdActive || effSec >= 0,
          fps: currentFps,
          ts: Date.now(),
          cloudsLoaded: cloudLoadedIdsRef.current.size,
          cloudsTotal: activeClouds.length,
          cloudsVisible: visibleCloudCount
        });
      }

      rafId = window.requestAnimationFrame(tickAll);
    };

    rafId = window.requestAnimationFrame(tickAll);
    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafId);
      if (isActiveSlide && !viewerStaticPreview) {
        publishStatus({
          role: viewerRole,
          cloudsRunning: false,
          birdRunning: false,
          fps: 0,
          ts: Date.now(),
          cloudsLoaded: cloudLoadedIdsRef.current.size,
          cloudsTotal: activeClouds.length,
          cloudsVisible: 0
        });
      }
      try {
        statusChannel?.close();
      } catch {
        // ignore
      }
    };
  }, [
    skyActive,
    isActiveSlide,
    viewerStaticPreview,
    prefersReducedMotion,
    viewerRole,
    smoothMode,
    activeClouds,
    line1CostCurve,
    setLineRevealStyle,
    applyCompletedVisualState
  ]);

  const drumPlayState: 'running' | 'paused' = skyActive ? 'running' : 'paused';

  const markCloudLoaded = useCallback((clusterId: string) => {
    if (!cloudLoadedIdsRef.current.has(clusterId)) {
      cloudLoadedIdsRef.current.add(clusterId);
      setCloudsLoadedCount(cloudLoadedIdsRef.current.size);
    }
  }, []);

  const markCloudError = useCallback((clusterId: string, src: string) => {
    if (cloudLoadedIdsRef.current.delete(clusterId)) {
      setCloudsLoadedCount(cloudLoadedIdsRef.current.size);
    }
    setCloudImgErrors((prev) => (prev[src] ? prev : { ...prev, [src]: true }));
  }, []);

  // Broadcast initial load count even on static console preview before projector loop ticks
  useEffect(() => {
    if (!isActiveSlide) return;
    const visibleAtRest = activeClouds.filter((c) => {
      const staticX = -c.laneMaxW + c.offsetPx;
      return staticX + c.width > 0 && staticX < 1920;
    }).length;
    const detail: ClosingSlideLiveStatus = {
      role: viewerRole,
      cloudsRunning: skyActive,
      birdRunning: skyActive,
      fps: skyActive ? 60 : 0,
      ts: Date.now(),
      cloudsLoaded: cloudsLoadedCount,
      cloudsTotal: activeClouds.length,
      cloudsVisible: visibleAtRest
    };
    try {
      window.dispatchEvent(new CustomEvent('closing-slide-status', { detail }));
    } catch {
      // ignore
    }
  }, [cloudsLoadedCount, viewerRole, skyActive, isActiveSlide, activeClouds]);

  const renderCloudCluster = (c: CloudClusterSpec) => {
    const h = Math.round(c.width * c.aspect);
    const staticX = -c.laneMaxW + c.offsetPx;
    const nearBird = computeBirdProximityFactor(staticX, c.topPx, c.width, h, 48);
    const inTextZone = computeTextZoneFactor(staticX, c.topPx, c.width, h, 110);
    const textCappedOp = c.opacity * (1 - inTextZone) + Math.min(c.opacity, 0.18) * inTextZone;
    const birdSoftOp =
      textCappedOp * (1 - nearBird) + Math.max(0.15, textCappedOp * 0.45) * nearBird;
    const edgeFade = clamp((staticX + c.width) / 160, 0, 1) * clamp((1920 - staticX) / 160, 0, 1);
    return (
      <div
        key={c.id}
        ref={(el) => {
          cloudRefs.current[c.id] = el;
        }}
        style={{
          left: 0,
          top: c.topPx,
          width: c.width,
          height: h,
          opacity: Number((birdSoftOp * edgeFade).toFixed(3)),
          transform: `translate3d(${staticX.toFixed(1)}px, 0, 0)`,
          willChange: skyActive ? 'transform' : undefined
        }}
        className="absolute"
      >
        {!cloudImgErrors[c.src] ? (
          <img
            ref={(imgEl) => {
              if (imgEl && imgEl.complete && imgEl.naturalWidth > 0) {
                markCloudLoaded(c.id);
              }
            }}
            src={c.src}
            alt=""
            draggable={false}
            decoding="async"
            onLoad={() => markCloudLoaded(c.id)}
            onError={() => markCloudError(c.id, c.src)}
            style={
              c.flip
                ? { transform: 'scaleX(-1)', filter: CLOUD_FILTER }
                : { filter: CLOUD_FILTER }
            }
            className="h-full w-full object-contain"
          />
        ) : (
          <div style={{ filter: CLOUD_FILTER }} className="h-full w-full">
            <FallbackCloudSvg />
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      ref={stageRef}
      data-testid="closing-thankyou-slide"
      className="relative h-full w-full overflow-visible select-none text-[#F6EEDC]"
      style={{
        background:
          'linear-gradient(180deg, #140D0B 0%, #3A0F10 56%, #5A1A12 100%)'
      }}
    >
      {/* Background & Scenic Layers clipped cleanly inside 1920x1080 stage */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        {/* Layer 1 (z-2): Central radial glow + 14 slow-rising golden dust motes */}
        <div
          className="absolute inset-0 z-[2]"
          style={{
            background:
              'radial-gradient(ellipse 68% 46% at 50% 92%, rgba(200,150,62,0.34) 0%, rgba(122,56,22,0.18) 52%, rgba(20,13,11,0) 78%)'
          }}
        />

        {!smoothMode && (
        <div className="absolute inset-0 z-[2]">
          {GOLDEN_DUST.map((d) => (
            <div
              key={d.id}
              ref={(el) => {
                dustRefs.current[d.id] = el;
              }}
              style={{
                left: d.x,
                top: d.startY,
                width: d.size,
                height: d.size,
                opacity: 0,
                background:
                  'radial-gradient(circle, #F5CF7E 0%, rgba(245,207,126,0.55) 45%, rgba(245,207,126,0) 75%)',
                willChange: skyActive ? 'transform' : undefined
              }}
              className="absolute rounded-full"
            />
          ))}
        </div>
        )}

        {/* Layer 3 (z-5 & z-6): Symmetric Dark Burgundy Mountains (below all cloud layers z-7/z-8) */}
        <svg
          viewBox="0 0 1920 330"
          preserveAspectRatio="none"
          className="absolute inset-x-0 bottom-0 z-[5] h-[324px] w-full"
          style={{
            opacity: sceneEntered ? 1 : 0,
            transition: 'opacity 1.1s ease-out'
          }}
        >
          {/* Back ridge symmetric around x=960 */}
          <path
            d="M 0 330 L 0 24 C 125 6, 260 44, 415 112 C 565 178, 745 232, 960 232 C 1175 232, 1355 178, 1505 112 C 1660 44, 1795 6, 1920 24 L 1920 330 Z"
            fill="#3A0F10"
            opacity="0.5"
          />
        </svg>

        <svg
          viewBox="0 0 1920 330"
          preserveAspectRatio="none"
          className="absolute inset-x-0 bottom-0 z-[6] h-[324px] w-full"
          style={{
            opacity: sceneEntered ? 1 : 0,
            transition: 'opacity 1.2s ease-out 0.1s'
          }}
        >
          {/* Front ridge symmetric around x=960 */}
          <path
            d="M 0 330 L 0 74 C 145 58, 285 96, 440 162 C 590 226, 760 258, 960 258 C 1160 258, 1330 226, 1480 162 C 1635 96, 1775 58, 1920 74 L 1920 330 Z"
            fill="#2A0B0C"
            opacity="0.85"
          />
        </svg>

        {/* Layer 4 (z-7 & z-8): Independent Golden Cloud Clusters strictly ABOVE mountains/glow and BELOW birds/drum/text */}
        <div className="absolute inset-0 z-[7]">
          {activeClouds.filter((c) => c.laneIndex <= 2).map(renderCloudCluster)}
        </div>
        <div className="absolute inset-0 z-[8]">
          {activeClouds.filter((c) => c.laneIndex >= 3).map(renderCloudCluster)}
        </div>

        {/* Layer 5 (z-9): Three Small Sky Lac Birds (above all clouds, strictly below text z-20, 0.12 across text zone) */}
        <div className="absolute inset-0 z-[9]">
          {SKY_BIRDS.map((b, idx) => {
            const startX = b.dir === 1 ? -b.width - 20 : 1920 + 20;
            return (
              <div
                key={b.id}
                ref={(el) => {
                  skyBirdRefs.current[b.id] = el;
                }}
                data-testid={idx === 0 ? 'closing-lac-bird' : `closing-lac-bird-${idx + 1}`}
                style={{
                  left: 0,
                  top: 0,
                  width: b.width,
                  height: b.height,
                  opacity: 0,
                  transform: `translate3d(${startX}px, ${b.baseY}px, 0) rotate(${b.baseTiltDeg}deg)`,
                  willChange: skyActive ? 'transform' : undefined
                }}
                className="absolute"
              >
                {!birdImgError ? (
                  <img
                    src={LAC_BIRD_SRC}
                    alt=""
                    draggable={false}
                    decoding="async"
                    onError={() => setBirdImgError(true)}
                    style={{
                      transform: b.dir === -1 ? 'scaleX(-1)' : undefined,
                      filter: 'brightness(1.06) saturate(1.05)'
                    }}
                    className="h-full w-full object-contain"
                  />
                ) : (
                  <div
                    style={b.dir === -1 ? { transform: 'scaleX(-1)' } : undefined}
                    className="h-full w-full"
                  >
                    <FallbackLacBirdSvg />
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* Layer 6 (z-10): Golden Bronze Drum (1060px, apex ~58% height, 50s spin, 9s diagonal sheen, Step 1 ring pulse) */}
        <div
          className="absolute z-[10]"
          style={{
            left: 960,
            top: 1158,
            width: 1380,
            height: 1380,
            marginLeft: -690,
            marginTop: -690,
            transform: sceneEntered ? 'translate3d(0, 0, 0)' : 'translate3d(0, 140px, 0)',
            opacity: sceneEntered ? 1 : 0,
            transition: prefersReducedMotion
              ? 'opacity 0.6s ease-out'
              : 'transform 1.2s cubic-bezier(0.22, 1, 0.36, 1), opacity 1.0s ease-out'
          }}
        >
          {/* Radial golden halo breathing 0.5 <-> 0.8 (7s) */}
          <div
            ref={haloRef}
            className="absolute inset-0 rounded-full"
            style={{
              opacity: 0.65,
              background:
                'radial-gradient(circle, rgba(235,188,100,0.68) 0%, rgba(200,150,62,0.34) 44%, rgba(122,74,30,0.12) 64%, transparent 74%)'
            }}
          />

          {/* Expanding golden ring pulse radiating from drum center on completion / Next jump */}
          {(writingDone || highlight >= 1 || step >= 1) && (
            <div
              key={`drum-ring-${replaySeq}`}
              className="animate-closing-drum-ring absolute top-1/2 left-1/2 h-[1180px] w-[1180px] -mt-[590px] -ml-[590px] rounded-full border-2 border-[#F5CF7E]/75 shadow-[0_0_40px_rgba(245,207,126,0.45)]"
            />
          )}

          {/* Dark backing disc under drum */}
          <div
            className="absolute top-1/2 left-1/2 h-[1080px] w-[1080px] -mt-[540px] -ml-[540px] rounded-full"
            style={{
              background:
                'radial-gradient(circle, #180C09 0%, #24100D 72%, rgba(26,12,10,0.92) 94%, transparent 100%)',
              boxShadow: '0 0 64px rgba(200,150,62,0.24)'
            }}
          />

          {/* Circular clipping container enclosing rotating img & 9s diagonal sheen */}
          <div className="absolute top-1/2 left-1/2 h-[1060px] w-[1060px] -mt-[530px] -ml-[530px] overflow-hidden rounded-full">
            {!drumImgError ? (
              <img
                src={DECOR_FILES.trongDongVang.src}
                alt=""
                draggable={false}
                decoding="async"
                onError={() => setDrumImgError(true)}
                style={{
                  transformOrigin: '50% 50%',
                  willChange: skyActive ? 'transform' : undefined,
                  animationPlayState: drumPlayState
                }}
                className="animate-closing-drum block h-full w-full object-contain opacity-95"
              />
            ) : (
              <div
                style={{
                  transformOrigin: '50% 50%',
                  willChange: skyActive ? 'transform' : undefined,
                  animationPlayState: drumPlayState
                }}
                className="animate-closing-drum h-full w-full opacity-95"
              >
                <FallbackDrumSvg />
              </div>
            )}

            {/* 9s diagonal golden sheen sweeping across circular drum face */}
            <div
              ref={drumSheenRef}
              className="pointer-events-none absolute inset-y-0 -left-1/4 w-[150%]"
              style={{
                opacity: 0,
                background:
                  'linear-gradient(115deg, rgba(255,240,194,0) 36%, rgba(255,232,168,0.22) 49%, rgba(255,244,210,0.28) 52%, rgba(255,232,168,0) 64%)'
              }}
            />
          </div>
        </div>

        {/* Layer 7a (z-13): Subtle soft radial gold aura behind each flanking Lac bird (~1.3x body, opacity <= 0.25) */}
        <div
          style={{
            opacity: sceneEntered ? 0.24 : 0,
            transition: 'opacity 1.2s ease-out 0.15s'
          }}
          className="absolute inset-0 z-[13]"
        >
          <div
            style={{
              left: FLANK_BIRD_LEFT_X - Math.round(FLANK_BIRD_W * 0.15),
              top: FLANK_BIRD_TOP - Math.round(FLANK_BIRD_H * 0.15),
              width: Math.round(FLANK_BIRD_W * 1.3),
              height: Math.round(FLANK_BIRD_H * 1.3),
              background:
                'radial-gradient(ellipse at center, rgba(235,188,96,0.92) 0%, rgba(200,150,62,0.38) 46%, rgba(200,150,62,0) 72%)'
            }}
            className="absolute"
          />
          <div
            style={{
              left: FLANK_BIRD_RIGHT_X - Math.round(FLANK_BIRD_W * 0.15),
              top: FLANK_BIRD_TOP - Math.round(FLANK_BIRD_H * 0.15),
              width: Math.round(FLANK_BIRD_W * 1.3),
              height: Math.round(FLANK_BIRD_H * 1.3),
              background:
                'radial-gradient(ellipse at center, rgba(235,188,96,0.92) 0%, rgba(200,150,62,0.38) 46%, rgba(200,150,62,0) 72%)'
            }}
            className="absolute"
          />
        </div>

        {/* Layer 7b (z-14): Two Symmetric Sharp Golden Lac Birds on top of cloud area (opacity 1, no blur/shadow) */}
        <div
          style={{
            opacity: sceneEntered ? 1 : 0,
            transition: 'opacity 1.2s ease-out 0.15s'
          }}
          className="absolute inset-0 z-[14]"
        >
          {/* Left flanking bird facing right toward drum */}
          <div
            ref={flankLeftBirdRef}
            style={{
              left: FLANK_BIRD_LEFT_X,
              top: FLANK_BIRD_TOP,
              width: FLANK_BIRD_W,
              height: FLANK_BIRD_H,
              willChange: skyActive ? 'transform' : undefined
            }}
            className="absolute"
          >
            {!birdImgError ? (
              <img
                src={LAC_BIRD_SRC}
                alt=""
                draggable={false}
                decoding="async"
                onError={() => setBirdImgError(true)}
                style={{ filter: 'brightness(1.15) saturate(1.1)' }}
                className="h-full w-full object-contain"
              />
            ) : (
              <div style={{ filter: 'brightness(1.15) saturate(1.1)' }} className="h-full w-full">
                <FallbackLacBirdSvg />
              </div>
            )}
          </div>

          {/* Right flanking bird mirrored facing left toward drum */}
          <div
            ref={flankRightBirdRef}
            style={{
              left: FLANK_BIRD_RIGHT_X,
              top: FLANK_BIRD_TOP,
              width: FLANK_BIRD_W,
              height: FLANK_BIRD_H,
              willChange: skyActive ? 'transform' : undefined
            }}
            className="absolute"
          >
            {!birdImgError ? (
              <img
                src={LAC_BIRD_SRC}
                alt=""
                draggable={false}
                decoding="async"
                onError={() => setBirdImgError(true)}
                style={{ transform: 'scaleX(-1)', filter: 'brightness(1.15) saturate(1.1)' }}
                className="h-full w-full object-contain"
              />
            ) : (
              <div
                style={{ transform: 'scaleX(-1)', filter: 'brightness(1.15) saturate(1.1)' }}
                className="h-full w-full"
              >
                <FallbackLacBirdSvg />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Layer 8 (z-20): Centered Upper Typography Block (lines 1-3 in 6%-46%, lines 4-5 >= 40px above drum apex) */}
      <div className="relative z-20 flex h-full w-full flex-col items-center px-[48px] pt-[52px]">
        <div className="flex w-full max-w-[1820px] flex-col items-center text-center">
          {/* 1. "Cảm ơn": 260px #C8963E calligraphy + 1-time diagonal golden sheen after writing */}
          <h1
            className="font-closing-calligraphy relative leading-[0.9] font-normal text-[#C8963E]"
            style={{
              fontSize: 260,
              textShadow:
                '0 10px 28px rgba(10,5,4,0.92), 0 2px 6px rgba(10,5,4,0.96), 0 0 38px rgba(200,150,62,0.24)'
            }}
          >
            {isEditing ? (
              renderEditable(
                'title',
                def.title,
                titleMaxLen,
                (p, f) => commitField('title', p, f),
                { dark: true, singleLine: true, allowFormat: false, ariaLabel: 'Lời cảm ơn chính' }
              )
            ) : (
              <span
                ref={line1SpanRef}
                aria-label={line1Text}
                className="relative inline-block"
                style={{
                  padding: '24px 44px',
                  margin: '-24px -44px'
                }}
              >
                <span ref={line1InkBoxRef} className="inline-block whitespace-nowrap">
                  {line1Text}
                </span>

                {/* One-time subtle champagne sheen sweeping across "Cảm ơn" right after quill finishes (driven by DOM ref, zero setState) */}
                <span
                  ref={titleSheenWrapRef}
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 overflow-hidden"
                  style={{ display: 'none' }}
                >
                  <span
                    ref={titleSheenBarRef}
                    className="absolute inset-y-0 left-0 w-[260px]"
                    style={{
                      background:
                        'linear-gradient(90deg, rgba(255,244,204,0) 0%, rgba(255,244,204,0.16) 24%, rgba(255,244,204,0.36) 50%, rgba(255,244,204,0.16) 76%, rgba(255,244,204,0) 100%)'
                    }}
                  />
                </span>
              </span>
            )}
          </h1>

          {/* 2. "Thầy Cô và các bạn đã lắng nghe": 90px cream #F6EEDC, slight italic slant, fades + slides up 12px */}
          <div
            ref={line2WrapRef}
            style={{
              opacity: instantCompleted ? 1 : 0,
              transform: instantCompleted ? 'translate3d(0, 0, 0)' : 'translate3d(0, 12px, 0)',
              transition: instantCompleted
                ? 'none'
                : 'opacity 0.8s cubic-bezier(0.22, 1, 0.36, 1), transform 0.8s cubic-bezier(0.22, 1, 0.36, 1)'
            }}
            className="mt-[10px]"
          >
            <p
              className="font-closing-calligraphy relative leading-[1.08] font-normal italic text-[#F6EEDC]"
              style={{
                fontSize: 90,
                textShadow:
                  '0 8px 24px rgba(10,5,4,0.95), 0 2px 6px rgba(10,5,4,0.98)'
              }}
            >
              {isEditing
                ? renderEditable(
                    'subtitle',
                    def.subtitle ?? '',
                    subtitleMaxLen,
                    (p, f) => commitField('subtitle', p, f),
                    { dark: true, singleLine: true, allowFormat: false, ariaLabel: 'Dòng cảm ơn phụ' }
                  )
                : line2Text}
            </p>
          </div>

          {/* 3. Layer 9 (z-22): Ornate Golden Line (~900px wide) drawn with stroke-dashoffset 1.0s */}
          <svg
            ref={flourishSvgRef}
            viewBox="0 0 960 96"
            className="relative z-[22] mt-[6px] h-[40px] w-[900px] overflow-visible drop-shadow-[0_4px_12px_rgba(10,5,4,0.88)]"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="closing-flourish-grad" x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#9D7027" stopOpacity="0.45" />
                <stop offset="28%" stopColor="#E6BC68" stopOpacity="0.98" />
                <stop offset="50%" stopColor="#FFF0C4" stopOpacity="1" />
                <stop offset="76%" stopColor="#D7A144" stopOpacity="0.96" />
                <stop offset="100%" stopColor="#9D7027" stopOpacity="0.5" />
              </linearGradient>
            </defs>
            <path
              ref={flourishPathRef}
              d="M 52 48 C 185 68, 325 22, 480 42 C 625 60, 748 16, 862 34 C 912 42, 916 66, 868 68 C 824 70, 814 40, 854 30"
              fill="none"
              stroke="url(#closing-flourish-grad)"
              strokeWidth="4.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              style={
                instantCompleted
                  ? { strokeDasharray: 920, strokeDashoffset: 0, opacity: 1 }
                  : { strokeDasharray: 920, strokeDashoffset: 920, opacity: 1 }
              }
            />
          </svg>

          {/* 4. Invitation line (44px pale gold #E8C77A): strictly after underline & quill exit + 0.4s (fade + 16px slide up over 0.9s) */}
          <div
            ref={line4WrapRef}
            className="mt-[16px] flex max-w-[1800px] items-center justify-center text-center"
            style={{
              opacity: instantCompleted ? 1 : 0,
              transform: instantCompleted ? 'translate3d(0, 0, 0)' : 'translate3d(0, 16px, 0)'
            }}
          >
            <p
              className="font-display px-4 text-[44px] leading-[1.18] font-bold tracking-normal whitespace-nowrap text-[#E8C77A]"
              style={{
                textShadow:
                  '0 6px 24px rgba(10,5,4,0.98), 0 2px 6px rgba(10,5,4,0.98)'
              }}
            >
              {isEditing
                ? renderEditable(
                    'bottomLine',
                    inviteText,
                    bottomLineMaxLen,
                    (p, f) => commitField('bottomLine', p, f),
                    { dark: true, singleLine: true, allowFormat: false, ariaLabel: 'Lời mời trao đổi' }
                  )
                : inviteText}
            </p>
          </div>

          {/* 5. Group line (34px cream #F6EEDC): strictly 0.6s after Line 4 finishes (gentle fade in over 0.8s) */}
          <div
            ref={line5WrapRef}
            className="mt-[8px] flex max-w-[1560px] items-center justify-center text-center"
            style={{
              opacity: instantCompleted ? 0.85 : 0
            }}
          >
            <p
              className="px-6 text-[34px] leading-[1.18] font-semibold tracking-wide text-[#F6EEDC]"
              style={{
                textShadow: '0 4px 18px rgba(10,5,4,0.98), 0 2px 5px rgba(10,5,4,0.98)'
              }}
            >
              {isEditing
                ? renderEditable(
                    'footerLabel',
                    footerText,
                    footerLabelMaxLen,
                    (p, f) => commitField('footerLabel', p, f),
                    { dark: true, singleLine: true, allowFormat: false, ariaLabel: 'Dòng chân trang kết thúc' }
                  )
                : footerText}
            </p>
          </div>
        </div>
      </div>

      {/* Gold Ink Trail Dots Pool */}
      {!instantCompleted && !prefersReducedMotion && (
        <div className="pointer-events-none absolute inset-0 z-40" aria-hidden="true">
          {sparkPoolRef.current.map((_, idx) => (
            <div
              key={idx}
              ref={(el) => {
                sparkRefs.current[idx] = el;
              }}
              style={{
                width: 14,
                height: 14,
                opacity: 0,
                background:
                  'radial-gradient(circle, #FFF5CC 0%, #E6B756 48%, rgba(200,150,62,0) 75%)'
              }}
              className="absolute top-0 left-0 rounded-full"
            />
          ))}
        </div>
      )}

      {/* Layer 10 (z-50): Feather Quill Element */}
      {!instantCompleted && (
        <div
          ref={quillRef}
          data-testid="closing-quill-wrapper"
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-0 z-50"
          style={{
            opacity: 0,
            transform: 'translate3d(610px, 224px, 0)'
          }}
        >
          <div
            ref={quillTiltRef}
            style={{
              width: QUILL_DISPLAY_W,
              height: QUILL_DISPLAY_H,
              transformOrigin: '96.4% 99.5%',
              transform: `translate(-96.4%, -99.5%) rotate(${QUILL_BASE_TILT_DEG}deg)`
            }}
          >
            {!quillImgError ? (
              <img
                src={QUILL_SRC}
                alt=""
                draggable={false}
                decoding="async"
                onError={() => setQuillImgError(true)}
                className="h-full w-full object-contain drop-shadow-[0_14px_22px_rgba(10,5,4,0.65)]"
              />
            ) : (
              <FallbackFeatherQuillSvg />
            )}
          </div>
        </div>
      )}

      {/* Layer 11 (z-55): Thin Dong Son border at bottom edge (~40px, antique gold, opacity 0.8) */}
      <DecorSpaceStrip
        id="dongSon4"
        className="pointer-events-none absolute inset-x-0 bottom-0 z-[55] h-[40px] opacity-80"
        color="#C8963E"
      />
    </div>
  );
};

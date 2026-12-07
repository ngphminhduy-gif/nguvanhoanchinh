import PptxGenJS from 'pptxgenjs';
import QRCode from 'qrcode';
import { DECOR_ATTRIBUTION_CREDITS, DECOR_FILES } from '../content/decor';
import {
  ALLOWED_ASSET_SLOTS,
  IMAGE_LAYOUTS_BY_ID,
  SLIDES,
  getMemberPersonSlotId,
  getTotalMembersCount,
  members as defaultMembers
} from '../content/slides';
import { collectImageCredits } from './presentationHelpers';
import { buildHashSurveyUrl } from './routing';
import {
  DEFAULT_CHART_TITLES_4,
  DEFAULT_STATS_4,
  EMPTY_OVERRIDES,
  resolveEffectiveImageLayout,
  resolveSlidesWithOverrides
} from './slideOverrides';
import {
  aggregateRound1,
  aggregateRound2,
  filterVisibleResponses,
  getVisibleSlides,
  sortChartDataDesc
} from './surveyLogic';
import { parseVideoSource } from './videoHelpers';
import type {
  ChartDatum,
  ImageAssetRecord,
  LivePresentationState,
  PresentationOverrides,
  SharedAssetSlotId,
  SlideCardContent,
  SlideDefinition,
  SurveyResponseDoc,
  TeamMemberItem
} from '../types/survey';

const SLIDE_W = 13.3333; // 1920px / 144
const SLIDE_H = 7.5; // 1080px / 144
const MARGIN_X = 0.56; // ~80px
const CONTENT_W = SLIDE_W - MARGIN_X * 2;

const FONT_SERIF = 'Times New Roman';
const FONT_SANS = 'Arial';

const C = {
  PAPER: 'F6EEDC',
  DUSK: 'F4E9D2',
  CARD: 'FBF8F1',
  CREAM: 'EDE2C8',
  DARK: '1F1A17',
  DARK_CARD: '2A231F',
  INK: '1F1A17',
  GOLD: 'C8963E',
  GOLD_LIGHT: 'E3B462',
  GOLD_TEXT: '855814',
  CRIMSON: 'B3261E',
  JADE: '2F6F6B',
  JADE_LIGHT: '58B5AE',
  WHITE: 'FFFFFF'
} as const;

export interface ExportPptxOptions {
  live?: Partial<LivePresentationState>;
  overrides?: PresentationOverrides;
  assets?: Partial<Record<SharedAssetSlotId, ImageAssetRecord>>;
  responses?: SurveyResponseDoc[];
  includeHidden?: boolean;
  fileName?: string;
  onProgress?: (pct: number, label: string) => void;
}

export interface ExportPptxResult {
  fileName: string;
  slideCount: number;
}

function accentHex(accent?: SlideCardContent['accent']): string {
  switch (accent) {
    case 'jade':
      return C.JADE;
    case 'crimson':
      return C.CRIMSON;
    case 'ink':
      return C.INK;
    case 'gold':
    default:
      return C.GOLD;
  }
}

function accentTextHex(accent?: SlideCardContent['accent']): string {
  switch (accent) {
    case 'jade':
      return C.JADE;
    case 'crimson':
      return C.CRIMSON;
    case 'ink':
      return C.INK;
    case 'gold':
    default:
      return C.GOLD_TEXT;
  }
}

function sanitizeFilename(raw: string): string {
  const cleaned = raw.replace(/[<>:"/\\|?*\u0000-\u001f]+/g, '_').trim();
  return cleaned.endsWith('.pptx') ? cleaned : `${cleaned || 'Bai_thuyet_trinh_Ngu_Van_12'}.pptx`;
}

function extractInitial(rawName: string): string {
  const cleaned = rawName.replace(/[\[\]"'“”‘’()]/g, ' ').trim();
  if (!cleaned) return 'T';
  const match = cleaned.match(/[A-Za-zÀ-ỹĐđ0-9]/);
  return match ? match[0].toUpperCase() : cleaned.charAt(0).toUpperCase();
}

const publicPngCache = new Map<string, Promise<string | null>>();

/**
 * Loads a public transparent PNG asset in the browser, optionally applying opacity
 * or tint color (for black-stroke mask motifs such as dongSon2/dongSon4).
 * Returns null gracefully when running in headless/Node environments.
 */
async function loadPublicPngDataUrl(
  src: string,
  opts?: { opacity?: number; tintHex?: string; maxW?: number }
): Promise<string | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;
  const opacity = opts?.opacity ?? 1;
  const tintHex = opts?.tintHex ?? '';
  const maxW = opts?.maxW ?? 900;
  const cacheKey = `${src}|${opacity}|${tintHex}|${maxW}`;
  const existing = publicPngCache.get(cacheKey);
  if (existing) return existing;

  const task = (async (): Promise<string | null> => {
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error(`Failed to load ${src}`));
        img.src = src;
      });
      const ratio = img.naturalWidth > maxW ? maxW / img.naturalWidth : 1;
      const w = Math.max(1, Math.round(img.naturalWidth * ratio));
      const h = Math.max(1, Math.round(img.naturalHeight * ratio));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      ctx.globalAlpha = Math.max(0.02, Math.min(1, opacity));
      ctx.drawImage(img, 0, 0, w, h);

      if (tintHex) {
        ctx.globalCompositeOperation = 'source-in';
        ctx.globalAlpha = Math.max(0.02, Math.min(1, opacity));
        ctx.fillStyle = tintHex.startsWith('#') ? tintHex : `#${tintHex}`;
        ctx.fillRect(0, 0, w, h);
      }

      return canvas.toDataURL('image/png');
    } catch {
      return null;
    }
  })();

  publicPngCache.set(cacheKey, task);
  return task;
}

async function generateQrDataUrl(url: string): Promise<string | null> {
  if (!url) return null;
  try {
    return await QRCode.toDataURL(url, {
      width: 480,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#FFFFFF' }
    });
  } catch {
    return null;
  }
}

interface ResolvedMotifs {
  drumLightWatermark: string | null;
  drumDarkWatermark: string | null;
  dongSonGold: string | null;
  dongSon4Gold: string | null;
  hoaSenXanh: string | null;
  hoaSenDo: string | null;
  rongDoWatermark: string | null;
  mau2DaiDuoi: string | null;
  quillGold: string | null;
  birdGold: string | null;
}

async function resolveMotifs(): Promise<ResolvedMotifs> {
  const [
    drumLightWatermark,
    drumDarkWatermark,
    dongSonGold,
    dongSon4Gold,
    hoaSenXanh,
    hoaSenDo,
    rongDoWatermark,
    mau2DaiDuoi,
    quillGold,
    birdGold
  ] = await Promise.all([
    loadPublicPngDataUrl(DECOR_FILES.trongDongVang.src, { opacity: 0.1, maxW: 700 }),
    loadPublicPngDataUrl(DECOR_FILES.trongDongVang.src, { opacity: 0.14, maxW: 700 }),
    loadPublicPngDataUrl(DECOR_FILES.dongSon2.src, { opacity: 0.55, tintHex: C.GOLD, maxW: 600 }),
    loadPublicPngDataUrl(DECOR_FILES.dongSon4.src, { opacity: 0.55, tintHex: C.GOLD, maxW: 600 }),
    loadPublicPngDataUrl(DECOR_FILES.hoaSenXanh.src, { opacity: 0.9, maxW: 260 }),
    loadPublicPngDataUrl(DECOR_FILES.hoaSenDo.src, { opacity: 0.85, maxW: 260 }),
    loadPublicPngDataUrl(DECOR_FILES.rongDo.src, { opacity: 0.18, maxW: 480 }),
    loadPublicPngDataUrl(DECOR_FILES.mau2DaiDuoi.src, { opacity: 0.9, maxW: 800 }),
    loadPublicPngDataUrl('/assets/but-long-vu-vang.png', { opacity: 0.9, maxW: 300 }),
    loadPublicPngDataUrl('/assets/chim-lac-vang.png', { opacity: 0.85, maxW: 360 })
  ]);

  return {
    drumLightWatermark,
    drumDarkWatermark,
    dongSonGold,
    dongSon4Gold,
    hoaSenXanh,
    hoaSenDo,
    rongDoWatermark,
    mau2DaiDuoi,
    quillGold,
    birdGold
  };
}

function addPaperBackdrop(
  slide: PptxGenJS.Slide,
  bgHex: string = C.PAPER,
  drumPng?: string | null
): void {
  slide.background = { color: bgHex };
  // Subtle heritage margin frame
  slide.addShape('rect', {
    x: 0.18,
    y: 0.16,
    w: SLIDE_W - 0.36,
    h: SLIDE_H - 0.32,
    fill: { type: 'none' },
    line: { color: C.GOLD, width: 0.8, transparency: 55 }
  });
  if (drumPng) {
    slide.addImage({
      data: drumPng,
      x: SLIDE_W - 2.35,
      y: -0.75,
      w: 3.1,
      h: 3.1
    });
  }
}

function addDarkBackdrop(slide: PptxGenJS.Slide, drumPng?: string | null): void {
  slide.background = { color: C.DARK };
  slide.addShape('rect', {
    x: 0.24,
    y: 0.22,
    w: SLIDE_W - 0.48,
    h: SLIDE_H - 0.44,
    fill: { type: 'none' },
    line: { color: C.GOLD, width: 1.1, transparency: 55 }
  });
  if (drumPng) {
    slide.addImage({
      data: drumPng,
      x: SLIDE_W - 2.6,
      y: -0.7,
      w: 3.4,
      h: 3.4
    });
  }
}

function addSealStamp(
  slide: PptxGenJS.Slide,
  label: string,
  x: number,
  y: number,
  dark = false
): number {
  const text = (label || 'NGỮ VĂN 12').toUpperCase();
  const w = Math.min(2.6, Math.max(1.15, 0.36 + text.length * 0.095));
  slide.addShape('roundRect', {
    x,
    y,
    w,
    h: 0.34,
    rectRadius: 0.18,
    fill: { color: dark ? C.DARK_CARD : C.CRIMSON, transparency: dark ? 10 : 0 },
    line: { color: dark ? C.GOLD_LIGHT : C.CRIMSON, width: dark ? 1.1 : 0.75 }
  });
  slide.addText(text, {
    x,
    y,
    w,
    h: 0.34,
    align: 'center',
    valign: 'middle',
    fontFace: FONT_SANS,
    fontSize: 10.5,
    bold: true,
    color: dark ? C.GOLD_LIGHT : C.PAPER
  });
  return w;
}

function addTagBadge(
  slide: PptxGenJS.Slide,
  label: string,
  x: number,
  y: number,
  colorHex: string,
  width?: number
): number {
  const w = width ?? Math.min(1.9, Math.max(0.85, 0.28 + label.length * 0.075));
  slide.addShape('roundRect', {
    x,
    y,
    w,
    h: 0.28,
    rectRadius: 0.15,
    fill: { color: colorHex, transparency: 90 },
    line: { color: colorHex, width: 0.9, transparency: 45 }
  });
  slide.addText(label, {
    x,
    y,
    w,
    h: 0.28,
    align: 'center',
    valign: 'middle',
    fontFace: FONT_SANS,
    fontSize: 8.5,
    bold: true,
    color: colorHex
  });
  return w;
}

function addDigitalCircuitLine(
  slide: PptxGenJS.Slide,
  x: number,
  y: number,
  w: number,
  colorHex: string = C.GOLD
): void {
  slide.addShape('line', {
    x,
    y: y + 0.06,
    w,
    h: 0,
    line: { color: colorHex, width: 1.2, transparency: 55 }
  });
  for (const offset of [0, w * 0.35, w * 0.7, w - 0.08]) {
    slide.addShape('ellipse', {
      x: x + offset,
      y: y + 0.02,
      w: 0.08,
      h: 0.08,
      fill: { color: colorHex, transparency: 40 },
      line: { type: 'none' }
    });
  }
}

function addPhotoInBox(
  slide: PptxGenJS.Slide,
  asset: ImageAssetRecord | undefined,
  x: number,
  y: number,
  w: number,
  h: number,
  borderHex: string = C.GOLD,
  options?: { rounded?: boolean; captionInside?: boolean }
): boolean {
  if (!asset?.dataUrl) return false;
  slide.addShape('roundRect', {
    x,
    y,
    w,
    h,
    rectRadius: options?.rounded ? 0.45 : 0.12,
    fill: { color: C.CARD },
    line: { color: borderHex, width: 1.2, transparency: 20 }
  });
  const pad = 0.04;
  slide.addImage({
    data: asset.dataUrl,
    x: x + pad,
    y: y + pad,
    w: w - pad * 2,
    h: h - pad * 2,
    rounding: Boolean(options?.rounded),
    sizing: {
      type: asset.transform?.fit === 'contain' ? 'contain' : 'cover',
      w: w - pad * 2,
      h: h - pad * 2
    }
  });
  if (options?.captionInside && asset.caption.trim()) {
    slide.addShape('rect', {
      x: x + pad,
      y: y + h - 0.32,
      w: w - pad * 2,
      h: 0.28,
      fill: { color: C.DARK, transparency: 30 },
      line: { type: 'none' }
    });
    slide.addText(asset.caption.trim(), {
      x: x + pad + 0.06,
      y: y + h - 0.32,
      w: w - pad * 2 - 0.12,
      h: 0.28,
      valign: 'middle',
      fontFace: FONT_SANS,
      fontSize: 8.5,
      color: C.PAPER
    });
  }
  return true;
}

function addCardBox(
  slide: PptxGenJS.Slide,
  card: SlideCardContent,
  x: number,
  y: number,
  w: number,
  h: number,
  opts?: {
    dark?: boolean;
    titlePt?: number;
    bodyPt?: number;
    kicker?: string;
    indexBadge?: string;
    imageAsset?: ImageAssetRecord;
  }
): void {
  const dark = Boolean(opts?.dark);
  const stripe = accentHex(card.accent);
  const titleColor = dark ? C.GOLD_LIGHT : accentTextHex(card.accent);

  slide.addShape('roundRect', {
    x,
    y,
    w,
    h,
    rectRadius: 0.14,
    fill: { color: dark ? C.DARK_CARD : C.CARD },
    line: { color: dark ? C.GOLD : stripe, width: 1.1, transparency: dark ? 40 : 35 }
  });
  // Left accent bar
  slide.addShape('rect', {
    x,
    y: y + 0.06,
    w: 0.09,
    h: h - 0.12,
    fill: { color: stripe },
    line: { type: 'none' }
  });

  let textX = x + 0.24;
  let textW = w - 0.36;

  if (opts?.indexBadge) {
    slide.addShape('roundRect', {
      x: textX,
      y: y + (h - 0.72) / 2,
      w: 0.74,
      h: 0.72,
      rectRadius: 0.12,
      fill: { color: stripe, transparency: 88 },
      line: { type: 'none' }
    });
    slide.addText(opts.indexBadge, {
      x: textX,
      y: y + (h - 0.72) / 2,
      w: 0.74,
      h: 0.72,
      align: 'center',
      valign: 'middle',
      fontFace: FONT_SERIF,
      fontSize: 22,
      bold: true,
      color: titleColor
    });
    textX += 0.88;
    textW -= 0.88;
  }

  if (opts?.imageAsset?.dataUrl) {
    const imgW = Math.min(2.05, Math.max(1.45, w * 0.31));
    const imgH = imgW * 0.75;
    const imgX = x + w - imgW - 0.16;
    const imgY = y + Math.max(0.14, (h - imgH) / 2);
    addPhotoInBox(slide, opts.imageAsset, imgX, imgY, imgW, imgH, stripe);
    textW -= imgW + 0.2;
  }

  let cursorY = y + 0.18;
  if (opts?.kicker) {
    slide.addText(opts.kicker.toUpperCase(), {
      x: textX,
      y: cursorY,
      w: textW,
      h: 0.24,
      fontFace: FONT_SANS,
      fontSize: 9.5,
      bold: true,
      color: titleColor
    });
    cursorY += 0.24;
  }

  if (card.title && !opts?.indexBadge) {
    const titleH = card.title.length > 36 ? 0.62 : 0.4;
    slide.addText(card.title, {
      x: textX,
      y: cursorY,
      w: textW,
      h: titleH,
      valign: 'top',
      fontFace: FONT_SERIF,
      fontSize: opts?.titlePt ?? (card.title.length > 36 ? 16.5 : 19),
      bold: true,
      color: titleColor
    });
    cursorY += titleH + 0.06;
  }

  const descH = Math.max(0.45, y + h - cursorY - 0.16);
  slide.addText(card.description, {
    x: textX,
    y: opts?.indexBadge ? y + 0.16 : cursorY,
    w: textW,
    h: opts?.indexBadge ? h - 0.32 : descH,
    valign: opts?.indexBadge ? 'middle' : 'top',
    fontFace: FONT_SANS,
    fontSize: opts?.bodyPt ?? (card.description.length > 90 ? 13.5 : 15.5),
    color: dark ? C.PAPER : C.INK
  });
}

function addHorizontalChartCard(
  slide: PptxGenJS.Slide,
  title: string,
  data: ChartDatum[],
  x: number,
  y: number,
  w: number,
  h: number
): void {
  slide.addShape('roundRect', {
    x,
    y,
    w,
    h,
    rectRadius: 0.16,
    fill: { color: C.CARD },
    line: { color: C.GOLD, width: 1.1, transparency: 30 }
  });

  slide.addText(title, {
    x: x + 0.22,
    y: y + 0.16,
    w: w - 0.44,
    h: 0.54,
    valign: 'top',
    fontFace: FONT_SERIF,
    fontSize: 16.5,
    bold: true,
    color: C.INK
  });

  slide.addShape('line', {
    x: x + 0.22,
    y: y + 0.74,
    w: w - 0.44,
    h: 0,
    line: { color: C.GOLD, width: 0.8, transparency: 50 }
  });

  const rows = data.length > 0 ? data : [];
  if (rows.length === 0) {
    slide.addText('Chưa có dữ liệu khảo sát.', {
      x: x + 0.24,
      y: y + 1.2,
      w: w - 0.48,
      h: 0.6,
      align: 'center',
      fontFace: FONT_SANS,
      fontSize: 13,
      color: C.GOLD_TEXT
    });
    return;
  }

  const startY = y + 0.88;
  const availH = h - 1.04;
  const rowStep = availH / rows.length;
  const barColors = [C.JADE, C.GOLD, C.CRIMSON, '5A3A22'];

  rows.forEach((item, idx) => {
    const ry = startY + idx * rowStep;
    const barColor = barColors[idx % barColors.length];
    const labelH = Math.min(0.42, rowStep * 0.48);

    slide.addText(item.label, {
      x: x + 0.22,
      y: ry,
      w: w - 1.35,
      h: labelH,
      valign: 'middle',
      fontFace: FONT_SANS,
      fontSize: rows.length >= 4 ? 11 : 12,
      bold: true,
      color: C.INK
    });
    slide.addText(`${item.percent}% (${item.count})`, {
      x: x + w - 1.15,
      y: ry,
      w: 0.93,
      h: labelH,
      align: 'right',
      valign: 'middle',
      fontFace: FONT_SANS,
      fontSize: 11.5,
      bold: true,
      color: barColor
    });

    const trackY = ry + labelH + 0.04;
    const trackW = w - 0.44;
    const trackH = Math.min(0.2, Math.max(0.12, rowStep * 0.22));
    slide.addShape('roundRect', {
      x: x + 0.22,
      y: trackY,
      w: trackW,
      h: trackH,
      rectRadius: 0.1,
      fill: { color: C.CREAM },
      line: { type: 'none' }
    });

    if (item.percent > 0) {
      const fillW = Math.max(0.14, (trackW * Math.min(100, item.percent)) / 100);
      slide.addShape('roundRect', {
        x: x + 0.22,
        y: trackY,
        w: fillW,
        h: trackH,
        rectRadius: 0.1,
        fill: { color: barColor },
        line: { type: 'none' }
      });
    }
  });
}

function addSlideNotes(slide: PptxGenJS.Slide, def: SlideDefinition): void {
  const parts: string[] = [];
  if (def.speakerNotes?.trim()) parts.push(def.speakerNotes.trim());
  if (def.verificationNotes?.trim()) parts.push(`[Ghi chú kiểm chứng] ${def.verificationNotes.trim()}`);
  if (parts.length > 0) {
    slide.addNotes(parts.join('\n\n'));
  }
}

function addGenericPresetImages(
  slide: PptxGenJS.Slide,
  def: SlideDefinition,
  patch: PresentationOverrides['slides'][number] | undefined,
  assets: Partial<Record<SharedAssetSlotId, ImageAssetRecord>>
): { hasSideSplit: boolean; sidePosition: 'left' | 'right'; hasBottomStrip: boolean } {
  const resolved = resolveEffectiveImageLayout(def, patch, assets);
  if (resolved.presetId === 'none' || resolved.activeSlots.length === 0) {
    return { hasSideSplit: false, sidePosition: 'right', hasBottomStrip: false };
  }
  const uploadedSlots = resolved.activeSlots.filter((sid) => Boolean(assets[sid]?.dataUrl));
  if (uploadedSlots.length === 0) {
    return { hasSideSplit: false, sidePosition: resolved.sidePosition, hasBottomStrip: false };
  }

  if (resolved.presetId === 'side-large') {
    const sid = uploadedSlots[0];
    const x = resolved.sidePosition === 'left' ? MARGIN_X : SLIDE_W - MARGIN_X - 4.35;
    addPhotoInBox(slide, assets[sid], x, 1.38, 4.35, 5.25, C.GOLD, { captionInside: true });
    return { hasSideSplit: true, sidePosition: resolved.sidePosition, hasBottomStrip: false };
  }

  if (resolved.presetId === 'strip-3') {
    const gap = 0.25;
    const itemW = (CONTENT_W - gap * 2) / 3;
    uploadedSlots.slice(0, 3).forEach((sid, idx) => {
      addPhotoInBox(slide, assets[sid], MARGIN_X + idx * (itemW + gap), 5.05, itemW, 1.75, C.GOLD, {
        captionInside: true
      });
    });
    return { hasSideSplit: false, sidePosition: 'right', hasBottomStrip: true };
  }

  if (resolved.presetId === 'grid-2x2') {
    const startX = 7.75;
    const cellW = 2.4;
    const cellH = 2.25;
    const gap = 0.2;
    uploadedSlots.slice(0, 4).forEach((sid, idx) => {
      const col = idx % 2;
      const row = Math.floor(idx / 2);
      addPhotoInBox(
        slide,
        assets[sid],
        startX + col * (cellW + gap),
        1.42 + row * (cellH + gap),
        cellW,
        cellH,
        C.GOLD,
        { captionInside: true }
      );
    });
    return { hasSideSplit: true, sidePosition: 'right', hasBottomStrip: false };
  }

  return { hasSideSplit: false, sidePosition: 'right', hasBottomStrip: false };
}

function addStandardHeader(
  slide: PptxGenJS.Slide,
  def: SlideDefinition,
  opts: {
    titleColor?: string;
    underlineColor?: string;
    dark?: boolean;
    badges?: Array<{ label: string; color: string; width?: number }>;
    rightImage?: string | null;
    maxTitleWidth?: number;
  } = {}
): number {
  const dark = Boolean(opts.dark);
  let badgeX = MARGIN_X;
  const sealW = addSealStamp(slide, def.sealLabel || def.partLabel, badgeX, 0.42, dark);
  badgeX += sealW + 0.14;

  if (opts.badges) {
    for (const b of opts.badges) {
      const w = addTagBadge(slide, b.label, badgeX, 0.45, b.color, b.width);
      badgeX += w + 0.12;
    }
  }

  if (opts.rightImage) {
    slide.addImage({
      data: opts.rightImage,
      x: SLIDE_W - MARGIN_X - 0.88,
      y: 0.36,
      w: 0.84,
      h: 0.8
    });
  }

  const titleW = opts.maxTitleWidth ?? (opts.rightImage ? CONTENT_W - 1.15 : CONTENT_W);
  const titleFontPt = def.title.length > 52 ? 26 : def.title.length > 36 ? 29 : 32;
  slide.addText(def.title, {
    x: MARGIN_X,
    y: 0.86,
    w: titleW,
    h: 0.62,
    valign: 'top',
    fontFace: FONT_SERIF,
    fontSize: titleFontPt,
    bold: true,
    color: opts.titleColor ?? (dark ? C.PAPER : C.INK)
  });

  // Brush underline bar
  slide.addShape('roundRect', {
    x: MARGIN_X,
    y: 1.5,
    w: 2.8,
    h: 0.05,
    rectRadius: 0.03,
    fill: { color: opts.underlineColor ?? C.CRIMSON },
    line: { type: 'none' }
  });

  return 1.66;
}

export async function buildPresentationPptx(
  options: ExportPptxOptions = {}
): Promise<{ pptx: PptxGenJS; slideCount: number; fileName: string }> {
  const onProgress = options.onProgress;
  onProgress?.(5, 'Đang chuẩn bị dữ liệu slide…');

  const overrides = options.overrides ?? EMPTY_OVERRIDES;
  const assets = options.assets ?? {};
  const responses = options.responses ?? [];
  const live: Partial<LivePresentationState> = options.live ?? {};

  const resolvedSlides = resolveSlidesWithOverrides(SLIDES, overrides);
  const exportSlides = getVisibleSlides(
    resolvedSlides,
    options.includeHidden ? 'edit' : 'present'
  );

  const r1Visible = filterVisibleResponses(
    responses,
    1,
    Boolean(live.rehearsalMode),
    live.round1ClearedAt
  );
  const r2Visible = filterVisibleResponses(
    responses,
    2,
    Boolean(live.rehearsalMode),
    live.round2ClearedAt
  );
  const r1Agg = aggregateRound1(r1Visible);
  const r2Agg = aggregateRound2(r2Visible);
  const r2Sorted = sortChartDataDesc(r2Agg.actions);

  const surveyUrl = buildHashSurveyUrl(live.publicUrl ?? '');
  const [motifs, qrDataUrl] = await Promise.all([
    resolveMotifs(),
    surveyUrl ? generateQrDataUrl(surveyUrl) : Promise.resolve(null)
  ]);

  const pptx = new PptxGenJS();
  pptx.defineLayout({ name: 'STAGE_16x9', width: SLIDE_W, height: SLIDE_H });
  pptx.layout = 'STAGE_16x9';
  pptx.title = 'Bệ phóng hay Lực cản? – Ngữ văn 12 | Nhóm 1';
  pptx.subject = 'Công nghệ số, mạng xã hội và bản sắc văn hóa dân tộc của người trẻ';
  pptx.author = live.groupName?.trim() || 'Nhóm 1 · Ngữ văn 12';
  pptx.company = 'Tiết Nói và Nghe – Ngữ văn 12';

  const total = Math.max(1, exportSlides.length);

  for (let i = 0; i < exportSlides.length; i += 1) {
    const def = exportSlides[i];
    const patch = overrides.slides?.[def.number];
    const slide = pptx.addSlide();
    addSlideNotes(slide, def);
    onProgress?.(
      Math.min(90, Math.round(15 + ((i + 1) / total) * 75)),
      `Đang tạo slide ${i + 1}/${total} (${def.shortName})…`
    );

    switch (def.id) {
      case 'mo-dau':
      case 'video-ket': {
        const isClosingVideo = def.id === 'video-ket';
        addDarkBackdrop(slide, motifs.drumDarkWatermark);
        const parsedVideo = parseVideoSource(def.videoUrl);
        const hasVideo = parsedVideo.kind !== 'none' || Boolean(def.hasLocalVideo);

        if (!hasVideo) {
          addDigitalCircuitLine(slide, MARGIN_X, 0.55, 2.2, C.GOLD);
          addDigitalCircuitLine(slide, SLIDE_W - MARGIN_X - 2.2, SLIDE_H - 0.55, 2.2, C.GOLD);
        }

        addSealStamp(
          slide,
          def.sealLabel || (isClosingVideo ? 'VIDEO KẾT' : 'MỞ ĐẦU'),
          MARGIN_X,
          0.55,
          true
        );

        slide.addShape('roundRect', {
          x: 2.1,
          y: 1.9,
          w: SLIDE_W - 4.2,
          h: 3.65,
          rectRadius: 0.22,
          fill: { color: C.DARK_CARD, transparency: 12 },
          line: { color: C.GOLD, width: 1.4, transparency: 35 }
        });

        slide.addText(def.title || (isClosingVideo ? 'Video kết thúc' : 'Video mở đầu'), {
          x: 2.4,
          y: 2.35,
          w: SLIDE_W - 4.8,
          h: 0.9,
          align: 'center',
          valign: 'middle',
          fontFace: FONT_SERIF,
          fontSize: 38,
          bold: true,
          color: C.GOLD_LIGHT
        });

        slide.addText(def.subtitle || 'Tiết Nói và Nghe – Ngữ văn 12 | Nhóm 1', {
          x: 2.4,
          y: 3.35,
          w: SLIDE_W - 4.8,
          h: 0.55,
          align: 'center',
          valign: 'middle',
          fontFace: FONT_SANS,
          fontSize: 18,
          color: C.PAPER
        });

        const videoNote =
          parsedVideo.kind === 'youtube'
            ? `Video YouTube: https://youtu.be/${parsedVideo.youtubeId}`
            : parsedVideo.kind === 'url'
              ? `Liên kết video: ${parsedVideo.src}`
              : def.hasLocalVideo
                ? `Tệp video cục bộ: ${def.localVideoMeta?.fileName ?? (isClosingVideo ? 'Video kết thúc' : 'Video mở đầu')}`
                : def.speakerNotes || (isClosingVideo ? '(Phát video kết thúc)' : '(Phát video mở đầu 35–40 giây)');

        slide.addText(videoNote, {
          x: 2.6,
          y: 4.15,
          w: SLIDE_W - 5.2,
          h: 0.65,
          align: 'center',
          valign: 'middle',
          fontFace: FONT_SANS,
          fontSize: 13.5,
          italic: true,
          color: C.GOLD_LIGHT
        });
        break;
      }

      case 'bia': {
        addDarkBackdrop(slide, motifs.drumDarkWatermark);
        if (motifs.rongDoWatermark) {
          slide.addImage({
            data: motifs.rongDoWatermark,
            x: 0.45,
            y: SLIDE_H - 1.65,
            w: 2.9,
            h: 1.5
          });
        }

        const heroAsset = assets.slide1_hero;
        const hasHero = Boolean(heroAsset?.dataUrl);
        const textW = hasHero ? 7.7 : CONTENT_W - 0.8;

        addSealStamp(slide, def.sealLabel || 'MỞ ĐỀ', MARGIN_X, 0.58, true);

        if (hasHero) {
          addPhotoInBox(slide, heroAsset, SLIDE_W - MARGIN_X - 4.15, 1.45, 4.15, 4.65, C.GOLD, {
            captionInside: true
          });
        }

        const titleMatch = def.title.match(
          /^(.*?)\s*([“"]?Bệ phóng[”"]?)\s+(hay)\s+([“"]?Lực cản[”"]?)\s*(.*)$/i
        );
        if (titleMatch) {
          const [, prefix, booster, hay, barrier, suffix] = titleMatch;
          slide.addText(
            [
              { text: `${prefix.trim()} `, options: { color: C.PAPER, bold: true } },
              { text: `${booster.trim()} `, options: { color: C.JADE_LIGHT, bold: true } },
              { text: `${hay.trim()} `, options: { color: C.GOLD_LIGHT, italic: true } },
              { text: `${barrier.trim()} `, options: { color: 'E86A60', bold: true } },
              { text: suffix.trim(), options: { color: C.PAPER, bold: true } }
            ],
            {
              x: MARGIN_X,
              y: 1.55,
              w: textW,
              h: 3.9,
              valign: 'middle',
              fontFace: FONT_SERIF,
              fontSize: hasHero ? 30 : 35,
              lineSpacingMultiple: 1.22
            }
          );
        } else {
          slide.addText(def.title, {
            x: MARGIN_X,
            y: 1.55,
            w: textW,
            h: 3.9,
            valign: 'middle',
            fontFace: FONT_SERIF,
            fontSize: 33,
            bold: true,
            color: C.PAPER
          });
        }

        slide.addShape('roundRect', {
          x: MARGIN_X,
          y: 5.55,
          w: 3.4,
          h: 0.05,
          rectRadius: 0.03,
          fill: { color: C.GOLD },
          line: { type: 'none' }
        });

        slide.addText(def.subtitle || 'Tiết Nói và Nghe – Ngữ văn 12 | Nhóm 1', {
          x: MARGIN_X,
          y: 5.8,
          w: textW,
          h: 0.55,
          fontFace: FONT_SANS,
          fontSize: 17,
          bold: true,
          color: C.GOLD_LIGHT
        });
        break;
      }

      case 'lien-he': {
        addPaperBackdrop(slide, C.PAPER, motifs.drumLightWatermark);
        const topY = addStandardHeader(slide, def, {
          badges: [{ label: 'ONLINE', color: C.JADE, width: 0.95 }]
        });

        const cards = def.cards ?? [];
        const hasPhoto1 = Boolean(assets.slide2_main?.dataUrl);
        const hasPhoto2 = Boolean(assets.slide2_f2?.dataUrl);
        const useIntegrated = hasPhoto1 || hasPhoto2;

        const gridW = useIntegrated ? 8.4 : CONTENT_W;
        const gapX = 0.24;
        const gapY = 0.22;
        const colW = (gridW - gapX) / 2;
        const rows = Math.max(1, Math.ceil(cards.length / 2));
        const gridH = SLIDE_H - topY - 0.55;
        const cardH = (gridH - gapY * (rows - 1)) / rows;

        cards.forEach((card, idx) => {
          const col = idx % 2;
          const row = Math.floor(idx / 2);
          addCardBox(
            slide,
            card,
            MARGIN_X + col * (colW + gapX),
            topY + row * (cardH + gapY),
            colW,
            cardH,
            { bodyPt: 14.5 }
          );
        });

        if (useIntegrated) {
          const imgX = MARGIN_X + gridW + 0.25;
          const imgW = SLIDE_W - MARGIN_X - imgX;
          if (hasPhoto1) {
            addPhotoInBox(slide, assets.slide2_main, imgX, topY, imgW, cardH, C.JADE, {
              captionInside: true
            });
          }
          if (hasPhoto2) {
            addPhotoInBox(
              slide,
              assets.slide2_f2,
              imgX,
              topY + cardH + gapY,
              imgW,
              cardH,
              C.CRIMSON,
              { captionInside: true }
            );
          }
        }
        break;
      }

      case 'khong-gian-so': {
        addPaperBackdrop(slide, C.PAPER, motifs.drumLightWatermark);
        const topY = addStandardHeader(slide, def, {
          badges: [{ label: 'ONLINE', color: C.JADE, width: 0.95 }]
        });
        const imgState = addGenericPresetImages(slide, def, patch, assets);
        const areaX =
          imgState.hasSideSplit && imgState.sidePosition === 'left' ? MARGIN_X + 4.6 : MARGIN_X;
        const areaW = imgState.hasSideSplit ? CONTENT_W - 4.6 : CONTENT_W;

        const stats = def.stats4 ?? DEFAULT_STATS_4;
        const statColors = [C.JADE, C.GOLD_TEXT, C.CRIMSON];
        const stripeColors = [C.JADE, C.GOLD, C.CRIMSON];
        const gap = 0.28;
        const cardW = (areaW - gap * (stats.length - 1)) / Math.max(1, stats.length);
        const cardH = imgState.hasBottomStrip ? 2.1 : 3.25;

        stats.forEach((st, idx) => {
          const cx = areaX + idx * (cardW + gap);
          slide.addShape('roundRect', {
            x: cx,
            y: topY + 0.08,
            w: cardW,
            h: cardH,
            rectRadius: 0.16,
            fill: { color: C.CARD },
            line: { color: stripeColors[idx % stripeColors.length], width: 1.2, transparency: 30 }
          });
          slide.addShape('rect', {
            x: cx + 0.08,
            y: topY + 0.08,
            w: cardW - 0.16,
            h: 0.08,
            fill: { color: stripeColors[idx % stripeColors.length] },
            line: { type: 'none' }
          });
          slide.addText(st.valueText, {
            x: cx + 0.22,
            y: topY + 0.36,
            w: cardW - 0.44,
            h: 1.25,
            valign: 'middle',
            fontFace: FONT_SERIF,
            fontSize: imgState.hasBottomStrip ? 24 : 30,
            bold: true,
            color: statColors[idx % statColors.length]
          });
          slide.addText(st.label, {
            x: cx + 0.22,
            y: topY + (imgState.hasBottomStrip ? 1.4 : 1.75),
            w: cardW - 0.44,
            h: 1.2,
            valign: 'top',
            fontFace: FONT_SANS,
            fontSize: imgState.hasBottomStrip ? 14 : 16,
            bold: true,
            color: C.INK
          });
        });

        // ~80% Internet penetration bar
        if (!imgState.hasBottomStrip) {
          const barBoxY = topY + cardH + 0.35;
          slide.addShape('roundRect', {
            x: areaX,
            y: barBoxY,
            w: areaW,
            h: 0.72,
            rectRadius: 0.14,
            fill: { color: C.CARD },
            line: { color: C.GOLD, width: 1, transparency: 35 }
          });
          slide.addText('Tỉ lệ tiếp cận Internet', {
            x: areaX + 0.25,
            y: barBoxY,
            w: 2.5,
            h: 0.72,
            valign: 'middle',
            fontFace: FONT_SANS,
            fontSize: 13.5,
            bold: true,
            color: C.INK
          });
          const trackX = areaX + 2.8;
          const trackW = Math.max(2.2, areaW - 4.7);
          slide.addShape('roundRect', {
            x: trackX,
            y: barBoxY + 0.26,
            w: trackW,
            h: 0.2,
            rectRadius: 0.1,
            fill: { color: C.CREAM },
            line: { type: 'none' }
          });
          slide.addShape('roundRect', {
            x: trackX,
            y: barBoxY + 0.26,
            w: trackW * 0.8,
            h: 0.2,
            rectRadius: 0.1,
            fill: { color: C.JADE },
            line: { type: 'none' }
          });
          slide.addText('~80% dân số', {
            x: areaX + areaW - 1.75,
            y: barBoxY,
            w: 1.5,
            h: 0.72,
            align: 'right',
            valign: 'middle',
            fontFace: FONT_SERIF,
            fontSize: 17,
            bold: true,
            color: C.JADE
          });
        }

        if (def.footnote) {
          slide.addText(def.footnote, {
            x: areaX,
            y: SLIDE_H - 0.56,
            w: areaW,
            h: 0.3,
            align: 'right',
            fontFace: FONT_SANS,
            fontSize: 11.5,
            italic: true,
            color: C.GOLD_TEXT
          });
        }
        break;
      }

      case 'qr-khao-sat': {
        addDarkBackdrop(slide, motifs.drumDarkWatermark);

        // Left QR Card
        const qrBoxX = MARGIN_X;
        const qrBoxY = 1.1;
        const qrBoxW = 4.65;
        const qrBoxH = 5.55;
        slide.addShape('roundRect', {
          x: qrBoxX,
          y: qrBoxY,
          w: qrBoxW,
          h: qrBoxH,
          rectRadius: 0.2,
          fill: { color: C.WHITE },
          line: { color: C.GOLD, width: 1.8 }
        });

        if (qrDataUrl) {
          slide.addImage({
            data: qrDataUrl,
            x: qrBoxX + 0.45,
            y: qrBoxY + 0.35,
            w: qrBoxW - 0.9,
            h: qrBoxW - 0.9
          });
          slide.addText(surveyUrl, {
            x: qrBoxX + 0.25,
            y: qrBoxY + qrBoxW - 0.45,
            w: qrBoxW - 0.5,
            h: 0.75,
            align: 'center',
            valign: 'middle',
            fontFace: FONT_SANS,
            fontSize: 10,
            bold: true,
            color: C.INK
          });
        } else {
          slide.addShape('rect', {
            x: qrBoxX + 0.65,
            y: qrBoxY + 0.55,
            w: qrBoxW - 1.3,
            h: qrBoxW - 1.3,
            fill: { color: C.PAPER },
            line: { color: C.GOLD, width: 1.5, dashType: 'dash' }
          });
          slide.addText('MÃ QR KHẢO SÁT\n(Dán Link công khai trong Công cụ để tạo QR)', {
            x: qrBoxX + 0.75,
            y: qrBoxY + 1.4,
            w: qrBoxW - 1.5,
            h: 1.6,
            align: 'center',
            valign: 'middle',
            fontFace: FONT_SANS,
            fontSize: 13,
            bold: true,
            color: C.GOLD_TEXT
          });
        }

        // Right column
        const rightX = qrBoxX + qrBoxW + 0.48;
        const rightW = SLIDE_W - MARGIN_X - rightX;
        addSealStamp(slide, def.sealLabel || 'PHẦN 2', rightX, 0.58, true);

        slide.addText(def.title, {
          x: rightX,
          y: 1.04,
          w: rightW,
          h: 0.62,
          fontFace: FONT_SERIF,
          fontSize: 32,
          bold: true,
          color: C.PAPER
        });
        slide.addText(def.subtitle || '', {
          x: rightX,
          y: 1.66,
          w: rightW,
          h: 0.4,
          fontFace: FONT_SANS,
          fontSize: 14.5,
          bold: true,
          color: C.GOLD_LIGHT
        });

        const questions = def.surveyQuestions ?? [];
        slide.addShape('roundRect', {
          x: rightX,
          y: 2.2,
          w: rightW,
          h: 2.95,
          rectRadius: 0.16,
          fill: { color: C.DARK_CARD },
          line: { color: C.GOLD, width: 1.1, transparency: 35 }
        });

        questions.forEach((q, qIdx) => {
          const qy = 2.38 + qIdx * 0.88;
          slide.addText(`0${qIdx + 1}`, {
            x: rightX + 0.24,
            y: qy,
            w: 0.5,
            h: 0.72,
            valign: 'middle',
            fontFace: FONT_SERIF,
            fontSize: 19,
            bold: true,
            color: C.GOLD_LIGHT
          });
          slide.addText(q, {
            x: rightX + 0.78,
            y: qy,
            w: rightW - 1.0,
            h: 0.72,
            valign: 'middle',
            fontFace: FONT_SANS,
            fontSize: 15,
            color: C.PAPER
          });
        });

        slide.addShape('roundRect', {
          x: rightX,
          y: 5.36,
          w: rightW,
          h: 1.28,
          rectRadius: 0.16,
          fill: { color: C.DARK_CARD },
          line: { color: C.GOLD, width: 1.4, transparency: 25 }
        });
        slide.addText(`Khảo sát · Đã có ${r1Agg.totalResponses} / ${live.classSize ?? 40} bạn`, {
          x: rightX + 0.3,
          y: 5.36,
          w: rightW - 0.6,
          h: 1.28,
          valign: 'middle',
          fontFace: FONT_SERIF,
          fontSize: 22,
          bold: true,
          color: C.GOLD_LIGHT
        });
        break;
      }

      case 'kq-khao-sat-1': {
        addPaperBackdrop(slide, C.PAPER);
        const topY = addStandardHeader(slide, def, {
          badges: [
            { label: 'SURVEY', color: C.JADE, width: 0.88 },
            { label: 'SOCIAL MEDIA ANALYTICS', color: C.GOLD_TEXT, width: 1.85 }
          ],
          maxTitleWidth: 8.6
        });

        slide.addShape('roundRect', {
          x: SLIDE_W - MARGIN_X - 3.3,
          y: 0.48,
          w: 3.3,
          h: 0.64,
          rectRadius: 0.14,
          fill: { color: C.JADE },
          line: { type: 'none' }
        });
        slide.addText(`Đã có ${r1Agg.totalResponses} bạn trả lời`, {
          x: SLIDE_W - MARGIN_X - 3.3,
          y: 0.48,
          w: 3.3,
          h: 0.64,
          align: 'center',
          valign: 'middle',
          fontFace: FONT_SANS,
          fontSize: 15,
          bold: true,
          color: C.PAPER
        });

        if (motifs.dongSon4Gold) {
          slide.addImage({
            data: motifs.dongSon4Gold,
            x: MARGIN_X,
            y: topY - 0.05,
            w: CONTENT_W,
            h: 0.2
          });
        }

        const chartTitles4 = def.chartTitles4 ?? DEFAULT_CHART_TITLES_4;
        const chartDatasets = [r1Agg.hours, r1Agg.culture, r1Agg.view];
        const gap = 0.26;
        const chartW = (CONTENT_W - gap * 2) / 3;
        const chartY = topY + 0.24;
        const chartH = 4.08;

        chartDatasets.forEach((data, idx) => {
          addHorizontalChartCard(
            slide,
            chartTitles4[idx] ?? DEFAULT_CHART_TITLES_4[idx],
            data,
            MARGIN_X + idx * (chartW + gap),
            chartY,
            chartW,
            chartH
          );
        });

        const topView = [...r1Agg.view].sort((a, b) => b.count - a.count)[0];
        const takeawaySummary =
          def.bottomLine?.trim() ||
          (r1Agg.totalResponses > 0 && topView
            ? `Tổng hợp từ ${r1Agg.totalResponses}/${live.classSize ?? 40} bạn: "${topView.label}" chiếm ${topView.percent}% (${topView.count} ý kiến).`
            : `Dữ liệu khảo sát trực tiếp của lớp (${r1Agg.totalResponses}/${live.classSize ?? 40} bạn) làm cơ sở phân tích Bệ phóng & Lực cản.`);

        slide.addShape('roundRect', {
          x: MARGIN_X,
          y: chartY + chartH + 0.2,
          w: CONTENT_W,
          h: 0.72,
          rectRadius: 0.14,
          fill: { color: C.JADE },
          line: { color: C.GOLD, width: 1 }
        });
        slide.addText(takeawaySummary, {
          x: MARGIN_X + 0.28,
          y: chartY + chartH + 0.2,
          w: CONTENT_W - 0.56,
          h: 0.72,
          valign: 'middle',
          fontFace: FONT_SANS,
          fontSize: 14,
          bold: true,
          color: C.PAPER
        });
        break;
      }

      case 'be-phong': {
        addPaperBackdrop(slide, C.PAPER);
        const topY = addStandardHeader(slide, def, {
          titleColor: C.JADE,
          underlineColor: C.JADE,
          badges: [
            { label: '#VanHoaVietNam', color: C.JADE, width: 1.45 },
            { label: '#BanSacDanToc', color: C.GOLD_TEXT, width: 1.4 }
          ],
          rightImage: motifs.hoaSenXanh
        });

        const cards = def.cards ?? [];
        const frameSpecs = IMAGE_LAYOUTS_BY_ID['be-phong']?.frames ?? [];
        const hasAnyCardPhoto = frameSpecs.some((f) => Boolean(assets[f.slotId]?.dataUrl));
        const gap = 0.28;
        const colW = (CONTENT_W - gap * Math.max(0, cards.length - 1)) / Math.max(1, cards.length);

        cards.forEach((card, idx) => {
          const cx = MARGIN_X + idx * (colW + gap);
          const spec = frameSpecs[idx];
          if (hasAnyCardPhoto && spec && assets[spec.slotId]?.dataUrl) {
            addPhotoInBox(slide, assets[spec.slotId], cx, topY, colW, 2.35, C.JADE, {
              captionInside: true
            });
            addCardBox(slide, card, cx, topY + 2.52, colW, SLIDE_H - (topY + 2.52) - 0.45, {
              bodyPt: 14.5
            });
          } else {
            addCardBox(slide, card, cx, topY + 0.1, colW, SLIDE_H - topY - 0.65, {
              bodyPt: 16.5
            });
          }
        });
        break;
      }

      case 'luc-can': {
        addPaperBackdrop(slide, C.DUSK);
        if (motifs.rongDoWatermark) {
          slide.addImage({
            data: motifs.rongDoWatermark,
            x: SLIDE_W - 3.6,
            y: 0.35,
            w: 2.9,
            h: 1.5
          });
        }
        const topY = addStandardHeader(slide, def, {
          titleColor: C.CRIMSON,
          underlineColor: C.CRIMSON,
          badges: [
            { label: 'TIN SAI LỆCH', color: C.CRIMSON, width: 1.15 },
            { label: 'CẢNH BÁO', color: C.CRIMSON, width: 1.0 }
          ]
        });

        const cards = def.cards ?? [];
        const frameSpecs = IMAGE_LAYOUTS_BY_ID['luc-can']?.frames ?? [];
        const hasAnyCardPhoto = frameSpecs.some((f) => Boolean(assets[f.slotId]?.dataUrl));
        const gap = 0.28;
        const colW = (CONTENT_W - gap * Math.max(0, cards.length - 1)) / Math.max(1, cards.length);
        const warningH = 0.62;
        const cardH = hasAnyCardPhoto ? 2.55 : SLIDE_H - topY - warningH - 0.72;

        cards.forEach((card, idx) => {
          const cx = MARGIN_X + idx * (colW + gap);
          addCardBox(slide, card, cx, topY + 0.06, colW, cardH, {
            bodyPt: hasAnyCardPhoto ? 13.5 : 16
          });
          const spec = frameSpecs[idx];
          if (hasAnyCardPhoto && spec && assets[spec.slotId]?.dataUrl) {
            addPhotoInBox(
              slide,
              assets[spec.slotId],
              cx,
              topY + 0.06 + cardH + 0.18,
              colW,
              2.02,
              C.CRIMSON,
              { captionInside: true }
            );
          }
        });

        const warningLine =
          def.bottomLine?.trim() ||
          cards
            .map((c) => c.title)
            .filter(Boolean)
            .join(' · ');
        if (warningLine) {
          slide.addShape('roundRect', {
            x: MARGIN_X,
            y: SLIDE_H - 0.96,
            w: CONTENT_W,
            h: 0.56,
            rectRadius: 0.14,
            fill: { color: C.CRIMSON },
            line: { type: 'none' }
          });
          slide.addText(warningLine, {
            x: MARGIN_X + 0.25,
            y: SLIDE_H - 0.96,
            w: CONTENT_W - 0.5,
            h: 0.56,
            align: 'center',
            valign: 'middle',
            fontFace: FONT_SANS,
            fontSize: 13.5,
            bold: true,
            color: C.PAPER
          });
        }
        break;
      }

      case 'dinh-huong': {
        addPaperBackdrop(slide, C.PAPER);
        const topY = addStandardHeader(slide, def);
        const cols = def.cards ?? [];
        const frameSpecs = IMAGE_LAYOUTS_BY_ID['dinh-huong']?.frames ?? [];
        const hasColPhoto = frameSpecs.some((f) => Boolean(assets[f.slotId]?.dataUrl));
        const gap = 0.55;
        const colW = (CONTENT_W - gap) / 2;

        cols.forEach((col, idx) => {
          const cx = MARGIN_X + idx * (colW + gap);
          const kicker = idx % 2 === 0 ? 'Định hướng A' : 'Định hướng B';
          const spec = frameSpecs[idx];
          if (hasColPhoto && spec && assets[spec.slotId]?.dataUrl) {
            addPhotoInBox(
              slide,
              assets[spec.slotId],
              cx,
              topY,
              colW,
              2.55,
              idx % 2 === 0 ? C.JADE : C.CRIMSON,
              { captionInside: true }
            );
            addCardBox(slide, col, cx, topY + 2.72, colW, SLIDE_H - (topY + 2.72) - 0.45, {
              kicker,
              bodyPt: 14.5
            });
          } else {
            addCardBox(slide, col, cx, topY + 0.12, colW, SLIDE_H - topY - 0.65, {
              kicker,
              bodyPt: 17
            });
          }
        });
        break;
      }

      case 'bon-viec-lam-ngay': {
        addPaperBackdrop(slide, C.PAPER);
        const topY = addStandardHeader(slide, def, {
          badges: [{ label: 'DIGITAL CONTENT', color: C.JADE, width: 1.45 }]
        });
        if (motifs.dongSonGold) {
          slide.addImage({
            data: motifs.dongSonGold,
            x: MARGIN_X,
            y: topY - 0.04,
            w: CONTENT_W,
            h: 0.2
          });
        }

        const cards = def.cards ?? [];
        const actionSlots: SharedAssetSlotId[] = ['slide9_main', 'slide9_f2', 'slide9_f3', 'slide9_f4'];
        const gridY = topY + 0.25;
        const gapX = 0.3;
        const gapY = 0.25;
        const colW = (CONTENT_W - gapX) / 2;
        const rowH = (SLIDE_H - gridY - 0.48 - gapY) / 2;

        cards.forEach((card, idx) => {
          const col = idx % 2;
          const row = Math.floor(idx / 2);
          const slotId = actionSlots[idx];
          addCardBox(
            slide,
            card,
            MARGIN_X + col * (colW + gapX),
            gridY + row * (rowH + gapY),
            colW,
            rowH,
            {
              indexBadge: `0${idx + 1}`,
              bodyPt: 15,
              imageAsset: slotId ? assets[slotId] : undefined
            }
          );
        });
        break;
      }

      case 'cung-dong-hanh': {
        addPaperBackdrop(slide, C.PAPER);
        const topY = addStandardHeader(slide, def, {
          badges: [{ label: 'Gia đình · Nhà trường · Bản thân', color: C.JADE, width: 2.3 }]
        });
        const cards = def.cards ?? [];
        const gap = 0.32;
        const colW = (CONTENT_W - gap * Math.max(0, cards.length - 1)) / Math.max(1, cards.length);
        const cardY = topY + 0.16;
        const cardH = SLIDE_H - cardY - 0.95;

        // Horizontal connector circuit behind columns
        addDigitalCircuitLine(slide, MARGIN_X + 0.4, cardY + cardH * 0.5, CONTENT_W - 0.8, C.GOLD);

        cards.forEach((card, idx) => {
          addCardBox(slide, card, MARGIN_X + idx * (colW + gap), cardY, colW, cardH, {
            kicker: `0${idx + 1}`,
            bodyPt: 17
          });
        });

        if (motifs.mau2DaiDuoi) {
          slide.addImage({
            data: motifs.mau2DaiDuoi,
            x: (SLIDE_W - 2.2) / 2,
            y: SLIDE_H - 0.72,
            w: 2.2,
            h: 0.5
          });
        }
        break;
      }

      case 'kq-khao-sat-2': {
        addPaperBackdrop(slide, C.PAPER);
        const topY = addStandardHeader(slide, def, { maxTitleWidth: 8.6 });

        slide.addShape('roundRect', {
          x: SLIDE_W - MARGIN_X - 3.3,
          y: 0.48,
          w: 3.3,
          h: 0.64,
          rectRadius: 0.14,
          fill: { color: C.CRIMSON },
          line: { type: 'none' }
        });
        slide.addText(`Đã có ${r2Agg.totalRespondents} bạn cam kết`, {
          x: SLIDE_W - MARGIN_X - 3.3,
          y: 0.48,
          w: 3.3,
          h: 0.64,
          align: 'center',
          valign: 'middle',
          fontFace: FONT_SANS,
          fontSize: 15,
          bold: true,
          color: C.PAPER
        });

        const chartTitle = def.chartTitle11 ?? 'Cam kết hành động tuần này';
        const chartY = topY + 0.12;
        const chartH = 4.32;
        addHorizontalChartCard(slide, chartTitle, r2Sorted, MARGIN_X, chartY, CONTENT_W, chartH);

        const commitPrefix = def.commitSummaryPrefix11 ?? 'Cả lớp cùng cam kết';
        const summaryText =
          def.bottomLine?.trim() ||
          (r2Agg.totalRespondents > 0
            ? `${commitPrefix}: ${r2Agg.totalActionsCommitted} lượt cam kết hành động từ ${r2Agg.totalRespondents}/${live.classSize ?? 40} bạn.`
            : `${commitPrefix}: Số liệu cam kết tuần này của lớp sẽ cập nhật tại đây.`);

        slide.addShape('roundRect', {
          x: MARGIN_X,
          y: chartY + chartH + 0.18,
          w: CONTENT_W,
          h: 0.72,
          rectRadius: 0.14,
          fill: { color: C.JADE },
          line: { color: C.GOLD, width: 1 }
        });
        slide.addText(summaryText, {
          x: MARGIN_X + 0.28,
          y: chartY + chartH + 0.18,
          w: CONTENT_W - 0.56,
          h: 0.72,
          valign: 'middle',
          fontFace: FONT_SANS,
          fontSize: 14,
          bold: true,
          color: C.PAPER
        });
        break;
      }

      case 'y-nghia': {
        addDarkBackdrop(slide, motifs.drumDarkWatermark);
        addDigitalCircuitLine(slide, SLIDE_W - 3.6, 0.48, 2.2, C.GOLD);
        const topY = addStandardHeader(slide, def, {
          dark: true,
          titleColor: C.PAPER,
          underlineColor: C.GOLD
        });

        const cards = def.cards ?? [];
        const leftW = (CONTENT_W - 0.45) / 2;
        const mainH = 2.95;

        if (cards[0]) {
          addCardBox(slide, cards[0], MARGIN_X, topY + 0.06, leftW, mainH, {
            dark: true,
            titlePt: 20,
            bodyPt: 16
          });
        }

        // Right Thông điệp quote card
        const rightX = MARGIN_X + leftW + 0.45;
        slide.addShape('roundRect', {
          x: rightX,
          y: topY + 0.06,
          w: leftW,
          h: mainH,
          rectRadius: 0.16,
          fill: { color: C.DARK_CARD },
          line: { color: C.GOLD, width: 1.5, transparency: 25 }
        });
        slide.addText((def.bottomStripLabel ?? 'Thông điệp').toUpperCase(), {
          x: rightX + 0.3,
          y: topY + 0.28,
          w: leftW - 0.6,
          h: 0.34,
          fontFace: FONT_SANS,
          fontSize: 12,
          bold: true,
          color: C.GOLD_LIGHT
        });
        slide.addText(def.bottomLine ?? '', {
          x: rightX + 0.3,
          y: topY + 0.72,
          w: leftW - 0.6,
          h: 2.05,
          valign: 'middle',
          fontFace: FONT_SERIF,
          fontSize: 21,
          bold: true,
          italic: true,
          color: C.PAPER
        });

        // 3 keywords row
        const kwY = topY + mainH + 0.25;
        const kwGap = 0.28;
        const kwW = (CONTENT_W - kwGap * 2) / 3;
        ['01 · Bản lĩnh', '02 · Đối thoại', '03 · Bản sắc'].forEach((kw, kIdx) => {
          const kx = MARGIN_X + kIdx * (kwW + kwGap);
          slide.addShape('roundRect', {
            x: kx,
            y: kwY,
            w: kwW,
            h: 0.56,
            rectRadius: 0.14,
            fill: { color: C.DARK_CARD },
            line: { color: C.GOLD, width: 1, transparency: 40 }
          });
          slide.addText(kw, {
            x: kx,
            y: kwY,
            w: kwW,
            h: 0.56,
            align: 'center',
            valign: 'middle',
            fontFace: FONT_SERIF,
            fontSize: 16.5,
            bold: true,
            color: C.GOLD_LIGHT
          });
        });

        // Attribution footer
        const credits = collectImageCredits(assets, ALLOWED_ASSET_SLOTS);
        const allCredits = [
          ...DECOR_ATTRIBUTION_CREDITS,
          ...credits.map((c) => c.caption)
        ].join(' · ');
        slide.addText(`Nguồn ảnh/họa tiết: ${allCredits}`, {
          x: MARGIN_X,
          y: SLIDE_H - 0.85,
          w: CONTENT_W,
          h: 0.5,
          valign: 'middle',
          fontFace: FONT_SANS,
          fontSize: 11,
          color: C.GOLD_LIGHT
        });
        break;
      }

      case 'thanh-vien': {
        addPaperBackdrop(slide, C.PAPER, motifs.drumLightWatermark);
        if (motifs.dongSon4Gold) {
          slide.addImage({
            data: motifs.dongSon4Gold,
            x: MARGIN_X,
            y: 0.28,
            w: CONTENT_W,
            h: 0.22
          });
        }
        if (motifs.hoaSenDo) {
          slide.addImage({
            data: motifs.hoaSenDo,
            x: SLIDE_W - MARGIN_X - 0.85,
            y: 0.55,
            w: 0.8,
            h: 0.72
          });
        }

        const membersList: TeamMemberItem[] = def.members ?? defaultMembers;
        const totalMembers = getTotalMembersCount(membersList);
        const subtitle = def.subtitle?.trim() || `Nhóm 1 · ${totalMembers} thành viên`;

        slide.addText(def.title || 'ĐỘI NGŨ THỰC HIỆN', {
          x: MARGIN_X,
          y: 0.56,
          w: CONTENT_W - 1.1,
          h: 0.56,
          align: 'center',
          fontFace: FONT_SERIF,
          fontSize: 30,
          bold: true,
          color: C.INK
        });
        slide.addText(subtitle, {
          x: MARGIN_X,
          y: 1.12,
          w: CONTENT_W - 1.1,
          h: 0.36,
          align: 'center',
          fontFace: FONT_SANS,
          fontSize: 14.5,
          bold: true,
          color: C.JADE
        });

        const count = Math.max(1, membersList.length);
        const gapX = 0.24;
        const cardW = (CONTENT_W - gapX * (count - 1)) / count;
        const cardY = 1.65;
        const cardH = SLIDE_H - cardY - 0.5;
        const ribbonColors = [C.CRIMSON, C.JADE, C.GOLD];

        membersList.forEach((group, gIdx) => {
          const cx = MARGIN_X + gIdx * (cardW + gapX);
          const ribbonColor = ribbonColors[gIdx % ribbonColors.length];

          slide.addShape('roundRect', {
            x: cx,
            y: cardY,
            w: cardW,
            h: cardH,
            rectRadius: 0.16,
            fill: { color: C.CARD },
            line: { color: C.GOLD, width: 1.1, transparency: 25 }
          });

          // 2 portraits stacked cleanly inside top half
          const avatarD = Math.min(0.95, cardW * 0.42);
          const people = group.people ?? [];
          people.forEach((personName, pIdx) => {
            const py = cardY + 0.22 + pIdx * (avatarD + 0.58);
            const ax = cx + (cardW - avatarD) / 2;
            const slotId = getMemberPersonSlotId(group, gIdx, pIdx);
            const asset = assets[slotId];

            if (asset?.dataUrl) {
              slide.addImage({
                data: asset.dataUrl,
                x: ax,
                y: py,
                w: avatarD,
                h: avatarD,
                rounding: true,
                sizing: { type: 'cover', w: avatarD, h: avatarD }
              });
              slide.addShape('ellipse', {
                x: ax,
                y: py,
                w: avatarD,
                h: avatarD,
                fill: { type: 'none' },
                line: { color: C.GOLD, width: 1.4 }
              });
            } else {
              slide.addShape('ellipse', {
                x: ax,
                y: py,
                w: avatarD,
                h: avatarD,
                fill: { color: C.CREAM },
                line: { color: C.GOLD, width: 1.4 }
              });
              slide.addText(extractInitial(personName), {
                x: ax,
                y: py,
                w: avatarD,
                h: avatarD,
                align: 'center',
                valign: 'middle',
                fontFace: FONT_SERIF,
                fontSize: 20,
                bold: true,
                color: C.GOLD_TEXT
              });
            }

            const extraRole = group.extraRoles?.[personName];
            slide.addText(personName, {
              x: cx + 0.1,
              y: py + avatarD + 0.05,
              w: cardW - 0.2,
              h: 0.26,
              align: 'center',
              fontFace: FONT_SERIF,
              fontSize: 13.5,
              bold: true,
              color: C.INK
            });
            if (extraRole) {
              slide.addText(extraRole, {
                x: cx + 0.1,
                y: py + avatarD + 0.29,
                w: cardW - 0.2,
                h: 0.22,
                align: 'center',
                fontFace: FONT_SANS,
                fontSize: 9.5,
                bold: true,
                color: C.CRIMSON
              });
            }
          });

          // Role banner at bottom of card
          const roleText = group.roleFull?.trim() || group.role;
          const roleBoxH = 1.25;
          const roleY = cardY + cardH - roleBoxH - 0.12;
          slide.addShape('roundRect', {
            x: cx + 0.1,
            y: roleY,
            w: cardW - 0.2,
            h: roleBoxH,
            rectRadius: 0.1,
            fill: { color: ribbonColor, transparency: 88 },
            line: { color: ribbonColor, width: 0.8, transparency: 40 }
          });
          slide.addText(roleText, {
            x: cx + 0.16,
            y: roleY + 0.06,
            w: cardW - 0.32,
            h: roleBoxH - 0.12,
            align: 'center',
            valign: 'middle',
            fontFace: FONT_SANS,
            fontSize: 10.5,
            bold: true,
            color: C.INK
          });
        });
        break;
      }

      case 'ket-thuc': {
        addDarkBackdrop(slide, motifs.drumDarkWatermark);
        if (motifs.birdGold) {
          slide.addImage({
            data: motifs.birdGold,
            x: 0.75,
            y: 4.15,
            w: 1.9,
            h: 1.12
          });
          slide.addImage({
            data: motifs.birdGold,
            x: SLIDE_W - 2.65,
            y: 4.15,
            w: 1.9,
            h: 1.12,
            flipH: true
          });
        }
        if (motifs.quillGold) {
          slide.addImage({
            data: motifs.quillGold,
            x: SLIDE_W - 1.75,
            y: 0.85,
            w: 0.9,
            h: 3.4,
            rotate: 342
          });
        }

        const sealW = addSealStamp(
          slide,
          def.sealLabel || 'KẾT THÚC',
          (SLIDE_W - 1.45) / 2,
          0.95,
          true
        );
        void sealW;

        slide.addText(def.title || 'Cảm ơn', {
          x: 1.4,
          y: 1.7,
          w: SLIDE_W - 2.8,
          h: 1.55,
          align: 'center',
          valign: 'middle',
          fontFace: FONT_SERIF,
          fontSize: 64,
          bold: true,
          italic: true,
          color: C.GOLD_LIGHT
        });

        slide.addText(def.subtitle || 'Thầy Cô và các bạn đã lắng nghe', {
          x: 1.4,
          y: 3.35,
          w: SLIDE_W - 2.8,
          h: 0.65,
          align: 'center',
          valign: 'middle',
          fontFace: FONT_SERIF,
          fontSize: 28,
          bold: true,
          color: C.PAPER
        });

        slide.addShape('roundRect', {
          x: (SLIDE_W - 3.2) / 2,
          y: 4.2,
          w: 3.2,
          h: 0.04,
          rectRadius: 0.02,
          fill: { color: C.GOLD },
          line: { type: 'none' }
        });

        if (def.bottomLine) {
          slide.addText(def.bottomLine, {
            x: 2.0,
            y: 4.55,
            w: SLIDE_W - 4.0,
            h: 0.8,
            align: 'center',
            valign: 'middle',
            fontFace: FONT_SANS,
            fontSize: 16.5,
            italic: true,
            color: C.PAPER
          });
        }

        slide.addText(def.footerLabel || 'Tiết Nói và Nghe – Ngữ văn 12 | Nhóm 1', {
          x: 2.0,
          y: 6.25,
          w: SLIDE_W - 4.0,
          h: 0.5,
          align: 'center',
          valign: 'middle',
          fontFace: FONT_SANS,
          fontSize: 15,
          bold: true,
          color: C.GOLD_LIGHT
        });
        break;
      }

      default: {
        addPaperBackdrop(slide, C.PAPER, motifs.drumLightWatermark);
        const topY = addStandardHeader(slide, def);
        const cards = def.cards ?? [];
        const imgState = addGenericPresetImages(slide, def, patch, assets);
        const areaX =
          imgState.hasSideSplit && imgState.sidePosition === 'left' ? MARGIN_X + 4.6 : MARGIN_X;
        const areaW = imgState.hasSideSplit ? CONTENT_W - 4.6 : CONTENT_W;
        cards.forEach((c, idx) => {
          const ch = (SLIDE_H - topY - 0.6) / Math.max(1, cards.length);
          addCardBox(slide, c, areaX, topY + idx * (ch + 0.14), areaW, ch - 0.1);
        });
        break;
      }
    }

    // Slide number badge bottom-right (subtle)
    slide.addText(`${i + 1} / ${total}`, {
      x: SLIDE_W - 1.35,
      y: SLIDE_H - 0.42,
      w: 0.9,
      h: 0.26,
      align: 'right',
      fontFace: FONT_SANS,
      fontSize: 10,
      color:
        def.id === 'mo-dau' ||
        def.id === 'bia' ||
        def.id === 'qr-khao-sat' ||
        def.id === 'y-nghia' ||
        def.id === 'video-ket' ||
        def.id === 'ket-thuc'
          ? C.GOLD_LIGHT
          : C.GOLD_TEXT
    });
  }

  onProgress?.(95, 'Đang đóng gói tệp PowerPoint (.pptx)…');
  const fileName = sanitizeFilename(
    options.fileName ?? 'Bai_thuyet_trinh_Ngu_Van_12_Nhom_1.pptx'
  );

  return {
    pptx,
    slideCount: exportSlides.length,
    fileName
  };
}

export async function exportPresentationToPptx(
  options: ExportPptxOptions = {}
): Promise<ExportPptxResult> {
  const { pptx, slideCount, fileName } = await buildPresentationPptx(options);
  await pptx.writeFile({ fileName, compression: true });
  options.onProgress?.(100, 'Đã xuất tệp PPTX thành công');
  return { fileName, slideCount };
}

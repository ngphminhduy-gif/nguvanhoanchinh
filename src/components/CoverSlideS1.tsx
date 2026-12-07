import React, { useEffect, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { DECOR_FILES } from '../content/decor';
import { MOTION_TOKENS } from '../styles/motionTokens';
import { decodeImageWithTimeout } from '../utils/preloadAssets';
import type {
  FormattedFieldValue,
  ImageAssetRecord,
  ImageLayoutPresetId,
  ImageTransform,
  SelectedEditorElement,
  SharedAssetSlotId,
  SlideDefinition,
  SlideOverridePatch
} from '../types/survey';

const COVER_EASE = MOTION_TOKENS.ease;
const COVER_ICON_POP_EASE: [number, number, number, number] = [0.34, 1.35, 0.64, 1];
const COVER_SNAP_TRANSITION = { duration: 0.08, delay: 0, ease: 'easeOut' as const };
const COVER_INSTANT_TRANSITION = { duration: 0 };

const TITLE_CLIP_HIDDEN = 'inset(-20px 100% -24px -20px)';
const TITLE_CLIP_VISIBLE = 'inset(-20px -24px -24px -20px)';

export const COVER_TIMELINE = {
  backdrop: { delay: 0, duration: 0.5 },
  glow: { delay: 0, duration: 0.5 },
  drum: { delay: 0.2, duration: 0.8, fromX: 120 },
  wave: { delay: 0.3, duration: 0.7, fromY: 32 },
  temple: { delay: 0.35, duration: 0.65, fromY: 16 },
  phone: { delay: 0.5, duration: 0.7, fromY: 80, fromScale: 0.94 },
  swirls: { delay: 0.9, duration: 0.9, stagger: 0.05 },
  seal: { delay: 1.0, duration: 0.5, fromX: -48 },
  icons: {
    startDelay: 1.1,
    stagger: 0.1,
    duration: 0.38,
    fromScale: 0.5,
    order: ['tiktok', 'youtube', 'facebook', 'heart', 'like', 'wifi'] as const
  },
  title: {
    startDelay: 1.3,
    stagger: 0.22,
    duration: 0.52,
    fromY: 24
  },
  groupBar: {
    delay: 2.5,
    duration: 0.42,
    fromScaleX: 0.6,
    textDelay: 2.74,
    textDuration: 0.3
  },
  sky: {
    delay: 2.8,
    duration: 0.45
  },
  loopsStartMs: 3000,
  totalIntroMs: 3250,
  reducedFadeDuration: 0.2
} as const;

const PHONE_SRC = '/assets/aistudio/_i_n_tho_i_hi_n_th__c_ng_ch_a_Vi_t_Nam_6c422c04.png';
const TIKTOK_SRC =
  '/assets/aistudio/vecteezy_tiktok-logo-png-tikok-icon-transparent-png-tikok-app-logo-png_18930463_aba78f27.png';
const YOUTUBE_SRC =
  '/assets/aistudio/vecteezy_youtube-logo-png-youtube-icon-transparent_18930572_bf3e93d7.png';
const FACEBOOK_SRC =
  '/assets/aistudio/vecteezy_rectangle-facebook-icon-logo-symbol_56721979_d526ab4a.png';
const DRUM_SRC = DECOR_FILES.trongDongVang.src;
const CHIM_LAC_SRC = '/assets/chim-lac-vang.png';
const CLOUD_PRIMARY_SRC = '/assets/may-vang-3.png';
const CLOUD_SECONDARY_SRC = '/assets/may-vang-1.png';

export interface CoverSlideLiveStatus {
  role: 'projector' | 'console' | 'viewer';
  running: boolean;
  phoneActive: boolean;
  iconsActive: number;
  fps: number;
  ts: number;
  introDone?: boolean;
}

export interface CoverSlideS1Props {
  def: SlideDefinition;
  slidePatch?: SlideOverridePatch;
  assets: Partial<Record<SharedAssetSlotId, ImageAssetRecord>>;
  step: number;
  viewerRole: 'projector' | 'console' | 'viewer';
  viewerStaticPreview?: boolean;
  isEditing: boolean;
  reduceMotion: boolean;
  skipHeavyIntro: boolean;
  isActiveSlide: boolean;
  parallaxTrigger: number;
  hasRichTitle: boolean;
  presetId: ImageLayoutPresetId;
  primarySlot: SharedAssetSlotId;
  selectedImageSlot?: SharedAssetSlotId | null;
  drumLayoutId?: string;
  heroTitleLayoutId?: string;
  titleMaxLen: number;
  subtitleMaxLen: number;
  sealMaxLen: number;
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
      children?: React.ReactNode;
    }
  ) => React.ReactNode;
  commitField: (
    field: keyof SlideOverridePatch,
    plainText: string,
    nextFmt: FormattedFieldValue,
    fmtKey?: string
  ) => void;
  onSelectImageSlot?: (slotId: SharedAssetSlotId | null) => void;
  onSelectElement?: (el: SelectedEditorElement) => void;
  onSaveAssetOverride?: (
    slotId: SharedAssetSlotId,
    dataUrl: string,
    caption: string,
    transform?: ImageTransform
  ) => Promise<void> | void;
  onUpdateCaptionOverride?: (slotId: SharedAssetSlotId, caption: string) => Promise<void> | void;
  onUpdateTransformOverride?: (slotId: SharedAssetSlotId, transform: ImageTransform) => Promise<void> | void;
  onDeleteAssetOverride?: (slotId: SharedAssetSlotId) => Promise<void> | void;
  wrapWithImageLayout: (node: React.ReactNode) => React.ReactNode;
  smoothMode?: boolean;
}

type IconId = 'tiktok' | 'youtube' | 'facebook' | 'wifi' | 'heart' | 'like';
type BouncingIconId = 'tiktok' | 'youtube' | 'facebook' | 'heart' | 'like';

interface ParsedCoverTitle {
  prefix: string;
  booster: string;
  hay: string;
  barrier: string;
  suffix: string;
}

function parseCoverTitle(title: string): ParsedCoverTitle | null {
  const specific = title.match(
    /^(.*?)\s*([“"]?Bệ phóng[”"]?)\s+(hay)\s+([“"]?Lực cản[”"]?)\s*(.*)$/i
  );
  if (specific) {
    return {
      prefix: specific[1].trim(),
      booster: specific[2].trim(),
      hay: specific[3].trim(),
      barrier: specific[4].trim(),
      suffix: specific[5].trim()
    };
  }
  const generic = title.match(
    /^(.+?–)\s*([“"][^”"]+[”"])\s+(hay)\s+([“"][^”"]+[”"])\s*(.*)$/i
  );
  if (!generic) return null;
  return {
    prefix: generic[1].trim(),
    booster: generic[2].trim(),
    hay: generic[3].trim(),
    barrier: generic[4].trim(),
    suffix: generic[5].trim()
  };
}

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

const FallbackDrumSvg: React.FC = React.memo(() => (
  <svg viewBox="0 0 1000 1000" className="h-full w-full" fill="none" aria-hidden="true">
    <circle cx="500" cy="500" r="480" stroke="#E5B65B" strokeWidth="14" strokeOpacity="0.88" />
    <circle cx="500" cy="500" r="410" stroke="#D29A3E" strokeWidth="8" strokeDasharray="18 12" />
    <circle cx="500" cy="500" r="320" stroke="#F0CA7A" strokeWidth="6" />
    <circle cx="500" cy="500" r="215" stroke="#D29A3E" strokeWidth="5" strokeDasharray="10 10" />
    <circle cx="500" cy="500" r="115" stroke="#F5D98E" strokeWidth="6" />
    <polygon
      points="500,375 524,462 612,438 542,500 612,562 524,538 500,625 476,538 388,562 458,500 388,438 476,462"
      fill="#F7DC8C"
      opacity="0.9"
    />
  </svg>
));

const FallbackPhoneSvg: React.FC = React.memo(() => (
  <svg viewBox="0 0 320 480" className="h-full w-full" fill="none" aria-hidden="true">
    <rect x="24" y="16" width="272" height="448" rx="36" fill="#2A201A" stroke="#D6A24B" strokeWidth="10" />
    <rect x="38" y="32" width="244" height="416" rx="26" fill="#182B3A" />
    <rect x="116" y="42" width="88" height="18" rx="9" fill="#0F1115" />
    <path d="M 88 300 L 160 156 L 232 300 Z" fill="#B3261E" opacity="0.85" />
    <rect x="108" y="292" width="104" height="72" fill="#D9BE96" opacity="0.7" />
  </svg>
));

const FallbackTikTokSvg: React.FC = React.memo(() => (
  <svg viewBox="0 0 120 120" className="h-full w-full" fill="none" aria-hidden="true">
    <rect width="120" height="120" rx="24" fill="#121212" />
    <path
      d="M 67 28 V 72 C 67 82 59 90 49 90 C 39 90 31 82 31 72 C 31 62 39 54 49 54 V 64 C 44 64 41 67 41 72 C 41 77 44 80 49 80 C 54 80 57 77 57 72 V 28 H 67 C 69 38 77 45 87 46 V 56 C 78 55 71 51 67 46 Z"
      fill="#FFFFFF"
    />
  </svg>
));

const FallbackYouTubeSvg: React.FC = React.memo(() => (
  <svg viewBox="0 0 130 92" className="h-full w-full" fill="none" aria-hidden="true">
    <rect width="130" height="92" rx="24" fill="#FF0000" />
    <polygon points="52,27 52,65 86,46" fill="#FFFFFF" />
  </svg>
));

const FallbackFacebookSvg: React.FC = React.memo(() => (
  <svg viewBox="0 0 120 120" className="h-full w-full" fill="none" aria-hidden="true">
    <rect width="120" height="120" rx="24" fill="#1877F2" />
    <path
      d="M 76 120 V 74 H 91 L 94 56 H 76 V 45 C 76 40 78 36 85 36 H 95 V 20 C 93 20 87 19 80 19 C 65 19 56 28 56 43 V 56 H 41 V 74 H 56 V 120 Z"
      fill="#FFFFFF"
    />
  </svg>
));

const FallbackLacBirdSvg: React.FC = React.memo(() => (
  <svg viewBox="0 0 220 130" className="h-full w-full" fill="none" aria-hidden="true">
    <path
      d="M 10 82 L 62 72 L 32 98 L 72 80 L 110 78 L 84 18 C 108 26, 128 46, 138 66 L 176 62 C 192 56, 206 62, 218 68 C 198 72, 182 74, 168 74 C 154 78, 138 82, 122 84 L 84 112 C 94 96, 96 88, 92 86 L 46 92 Z"
      fill="#C8963E"
    />
  </svg>
));

const FallbackCloudSvg: React.FC = React.memo(() => (
  <svg viewBox="0 0 360 120" className="h-full w-full" fill="none" aria-hidden="true">
    <path
      d="M 24 88 C 52 60, 108 44, 168 58 C 204 26, 276 32, 336 74 C 296 88, 232 96, 160 94 C 98 92, 58 98, 24 88 Z"
      fill="#D8A74C"
      fillOpacity="0.6"
    />
  </svg>
));

const PARTICLE_SLOTS: Array<{ kind: 'heart' | 'like'; size: number }> = [
  { kind: 'heart', size: 30 },
  { kind: 'like', size: 32 },
  { kind: 'heart', size: 28 },
  { kind: 'like', size: 34 },
  { kind: 'heart', size: 31 }
];

const ICON_ORBIT_SPECS: Record<
  IconId,
  { ampX: number; ampY: number; period: number; phase: number; rotAmp: number; figure8: boolean }
> = {
  tiktok: { ampX: 18, ampY: 20, period: 5.6, phase: 0.0, rotAmp: 6.0, figure8: true },
  youtube: { ampX: 18, ampY: 20, period: 6.8, phase: 1.7, rotAmp: 5.5, figure8: false },
  facebook: { ampX: 18, ampY: 20, period: 7.6, phase: 3.1, rotAmp: 6.0, figure8: true },
  wifi: { ampX: 18, ampY: 14, period: 6.2, phase: 0.9, rotAmp: 5.0, figure8: false },
  heart: { ampX: 18, ampY: 16, period: 5.4, phase: 2.3, rotAmp: 6.0, figure8: true },
  like: { ampX: 18, ampY: 20, period: 7.2, phase: 4.2, rotAmp: 6.0, figure8: false }
};

export const CoverSlideS1: React.FC<CoverSlideS1Props> = ({
  def,
  step,
  viewerRole,
  viewerStaticPreview = false,
  isEditing,
  skipHeavyIntro,
  isActiveSlide,
  hasRichTitle,
  presetId,
  drumLayoutId,
  heroTitleLayoutId,
  titleMaxLen,
  subtitleMaxLen,
  sealMaxLen,
  renderEditable,
  commitField,
  wrapWithImageLayout,
  smoothMode = false
}) => {
  const prefersReducedSystem = Boolean(useReducedMotion());
  const isDisabled = Boolean(def.effects?.disabled);
  const isProjector = viewerRole === 'projector';

  // Static snapshot for non-projector (#/xem, console preview), thumbnails, editing, disabled, or navigating back (◀)
  const instantCompleted = Boolean(
    !isProjector || viewerStaticPreview || isEditing || isDisabled || skipHeavyIntro
  );
  const forceCompleted = Boolean(step >= 1);

  // Full ~3s entrance runs ONLY on Projector fresh/forward entry when not reduced-motion
  const shouldPlayIntro = Boolean(!instantCompleted && !prefersReducedSystem);
  const introActive = Boolean(shouldPlayIntro && !forceCompleted);
  const reducedFadeOnly = Boolean(!instantCompleted && prefersReducedSystem && !forceCompleted);

  const [isTabVisible, setIsTabVisible] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.visibilityState !== 'hidden' : true
  );
  const [introSettled, setIntroSettled] = useState<boolean>(() => !introActive);

  const [drumImgErr, setDrumImgErr] = useState(false);
  const [phoneImgErr, setPhoneImgErr] = useState(false);
  const [tiktokImgErr, setTiktokImgErr] = useState(false);
  const [youtubeImgErr, setYoutubeImgErr] = useState(false);
  const [facebookImgErr, setFacebookImgErr] = useState(false);
  const [birdImgErr, setBirdImgErr] = useState(false);
  const [cloud1ImgErr, setCloud1ImgErr] = useState(false);
  const [cloud2ImgErr, setCloud2ImgErr] = useState(false);

  // Direct DOM refs for Layer 3 (rAF looping transforms ONLY — never shared with outer positioning or middle entrance)
  const phoneLoopRef = useRef<HTMLDivElement | null>(null);
  const phoneHaloRef = useRef<HTMLDivElement | null>(null);
  const phoneSheenRef = useRef<HTMLDivElement | null>(null);
  const swirlDash1Ref = useRef<SVGPathElement | null>(null);
  const swirlDash2Ref = useRef<SVGPathElement | null>(null);

  const iconLoopRefs = useRef<Record<IconId, HTMLDivElement | null>>({
    tiktok: null,
    youtube: null,
    facebook: null,
    wifi: null,
    heart: null,
    like: null
  });
  const bounceRefs = useRef<Record<BouncingIconId, HTMLDivElement | null>>({
    tiktok: null,
    youtube: null,
    facebook: null,
    heart: null,
    like: null
  });
  const ringRefs = useRef<Record<BouncingIconId, HTMLSpanElement | null>>({
    tiktok: null,
    youtube: null,
    facebook: null,
    heart: null,
    like: null
  });
  const wifiBarRefs = useRef<Array<SVGPathElement | null>>([null, null, null]);
  const particleRefs = useRef<Array<HTMLDivElement | null>>([null, null, null, null, null]);

  // Synchronous entrance completion tracking so each element starts looping immediately after it enters
  const enteredRef = useRef<{
    phone: boolean;
    swirls: boolean;
    icons: Record<IconId, boolean>;
  }>({
    phone: !introActive,
    swirls: !introActive,
    icons: {
      tiktok: !introActive,
      youtube: !introActive,
      facebook: !introActive,
      wifi: !introActive,
      heart: !introActive,
      like: !introActive
    }
  });

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVis = () => setIsTabVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // Warm-decode drum + phone silently without drifting the COVER_TIMELINE clock
  useEffect(() => {
    void decodeImageWithTimeout(DRUM_SRC, 1200);
    void decodeImageWithTimeout(PHONE_SRC, 1200);
  }, []);

  // Start looping animations on their separate inner wrappers once ~3s intro finishes (or immediately if skipped/completed)
  useEffect(() => {
    if (!introActive) {
      setIntroSettled(true);
      enteredRef.current = {
        phone: true,
        swirls: true,
        icons: {
          tiktok: true,
          youtube: true,
          facebook: true,
          wifi: true,
          heart: true,
          like: true
        }
      };
      return;
    }

    setIntroSettled(false);
    enteredRef.current = {
      phone: false,
      swirls: false,
      icons: {
        tiktok: false,
        youtube: false,
        facebook: false,
        wifi: false,
        heart: false,
        like: false
      }
    };

    const loopTimer = window.setTimeout(() => {
      enteredRef.current = {
        phone: true,
        swirls: true,
        icons: {
          tiktok: true,
          youtube: true,
          facebook: true,
          wifi: true,
          heart: true,
          like: true
        }
      };
      setIntroSettled(true);
    }, COVER_TIMELINE.loopsStartMs);

    return () => {
      window.clearTimeout(loopTimer);
    };
  }, [introActive]);

  // Run live rAF animation on Projector, active Console live preview, and #/xem viewer (NOT thumbnails/editor/disabled)
  const slideLive = Boolean(
    isActiveSlide && !viewerStaticPreview && !isEditing && !isDisabled && isTabVisible
  );
  const loopsActive = Boolean(slideLive && introSettled);

  // Single unified rAF clock driving ALL looping motion (starts after ~3s intro settles)
  useEffect(() => {
    let statusChannel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        statusChannel = new BroadcastChannel('cover-slide-status');
      }
    } catch {
      statusChannel = null;
    }

    const emitStatus = (payload: CoverSlideLiveStatus) => {
      try {
        window.dispatchEvent(new CustomEvent<CoverSlideLiveStatus>('cover-slide-status', { detail: payload }));
      } catch {
        // ignore
      }
      try {
        statusChannel?.postMessage(payload);
      } catch {
        // ignore
      }
    };

    const resetTransforms = () => {
      if (phoneLoopRef.current) phoneLoopRef.current.style.transform = '';
      if (phoneHaloRef.current) phoneHaloRef.current.style.opacity = '0.62';
      if (phoneSheenRef.current) {
        phoneSheenRef.current.style.opacity = '0';
        phoneSheenRef.current.style.transform = '';
      }
      if (swirlDash1Ref.current) swirlDash1Ref.current.style.opacity = '0';
      if (swirlDash2Ref.current) swirlDash2Ref.current.style.opacity = '0';
      (['tiktok', 'youtube', 'facebook', 'wifi', 'heart', 'like'] as IconId[]).forEach((id) => {
        const el = iconLoopRefs.current[id];
        if (el) el.style.transform = '';
      });
      (['tiktok', 'youtube', 'facebook', 'heart', 'like'] as BouncingIconId[]).forEach((id) => {
        const b = bounceRefs.current[id];
        const r = ringRefs.current[id];
        if (b) b.style.transform = '';
        if (r) {
          r.style.opacity = '0';
          r.style.transform = '';
        }
      });
      wifiBarRefs.current.forEach((bar) => {
        if (bar) bar.style.opacity = '0.9';
      });
      particleRefs.current.forEach((p) => {
        if (p) {
          p.style.opacity = '0';
          p.style.transform = '';
        }
      });
    };

    if (!loopsActive) {
      resetTransforms();
      if (isActiveSlide && !viewerStaticPreview) {
        emitStatus({
          role: viewerRole,
          running: false,
          phoneActive: false,
          iconsActive: 0,
          fps: 0,
          ts: Date.now(),
          introDone: introSettled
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

    const baseAmpScale = prefersReducedSystem ? 0.6 : 1;
    const periodMult = prefersReducedSystem ? 1.3 : 1;

    const startNow = performance.now();
    let rafId = 0;
    let fpsCounter = 0;
    let fpsWindowStart = startNow;
    let currentFps = 60;
    let lastStatusEmit = 0;

    // Non-colliding staggered bounce scheduler
    const bounceOrder: BouncingIconId[] = ['heart', 'tiktok', 'facebook', 'youtube', 'like'];
    const bouncePeriods: Record<BouncingIconId, number> = {
      heart: 5000 * periodMult,
      tiktok: 6000 * periodMult,
      facebook: 6800 * periodMult,
      youtube: 7500 * periodMult,
      like: 8000 * periodMult
    };
    const nextBounceAt: Record<BouncingIconId, number> = {
      heart: startNow + 1400 * periodMult,
      tiktok: startNow + 2600 * periodMult,
      facebook: startNow + 3800 * periodMult,
      youtube: startNow + 5000 * periodMult,
      like: startNow + 6200 * periodMult
    };
    let activeBounce: { id: BouncingIconId; startedAt: number } | null = null;
    const bounceDur = 550 * periodMult;
    const ringDur = 800 * periodMult;

    // Reusable 5-slot micro-particle pool (no React re-render per spawn)
    interface ActiveParticle {
      slotIdx: number;
      startX: number;
      startY: number;
      swayAmp: number;
      startedAt: number;
      duration: number;
    }
    const activeParticles: Array<ActiveParticle | null> = [null, null, null, null, null];
    let nextParticleSlot = 0;
    let nextParticleAt = startNow + 1200 * periodMult;
    const particleInterval = 2000 * periodMult;
    const particleDuration = 3400 * periodMult;

    const tick = (now: number) => {
      const tSec = (now - startNow) / 1000;
      const entered = enteredRef.current;
      const rampRaw = shouldPlayIntro ? Math.min(1, tSec / 0.55) : 1;
      const loopRamp = rampRaw < 1 ? rampRaw * rampRaw * (3 - 2 * rampRaw) : 1;
      const ampScale = baseAmpScale * loopRamp;

      // Real FPS measurement
      fpsCounter += 1;
      const fpsElapsed = now - fpsWindowStart;
      if (fpsElapsed >= 500) {
        currentFps = Math.max(1, Math.round((fpsCounter * 1000) / fpsElapsed));
        fpsCounter = 0;
        fpsWindowStart = now;
      }

      // 1) PHONE: float ±16px (5.5s), 3D tilt rotateY ±5° / rotateX ±3° (8s), Z-roll ±1.5° (11s), halo, screen sheen
      if (entered.phone) {
        if (phoneLoopRef.current) {
          const floatY = Math.sin((tSec * 2 * Math.PI) / (5.5 * periodMult)) * (16 * ampScale);
          if (smoothMode) {
            phoneLoopRef.current.style.transform = `translate3d(0px, ${floatY.toFixed(2)}px, 0px)`;
          } else {
            const rotY = Math.sin((tSec * 2 * Math.PI) / (8.0 * periodMult) + 0.65) * (5 * ampScale);
            const rotX = Math.cos((tSec * 2 * Math.PI) / (8.0 * periodMult) + 0.2) * (3 * ampScale);
            const rotZ = Math.sin((tSec * 2 * Math.PI) / (11.0 * periodMult) + 1.1) * (1.5 * ampScale);
            phoneLoopRef.current.style.transform = `perspective(1400px) translate3d(0px, ${floatY.toFixed(
              2
            )}px, 0px) rotateY(${rotY.toFixed(2)}deg) rotateX(${rotX.toFixed(2)}deg) rotateZ(${rotZ.toFixed(2)}deg)`;
          }
        }

        if (phoneHaloRef.current) {
          const haloWave = 0.5 + 0.5 * Math.sin((tSec * 2 * Math.PI) / (4.5 * periodMult));
          const haloOpacity = 0.62 + (0.45 + haloWave * 0.4 - 0.62) * loopRamp;
          const haloScale = 1 + haloWave * (0.045 * ampScale);
          phoneHaloRef.current.style.opacity = haloOpacity.toFixed(3);
          phoneHaloRef.current.style.transform = `scale(${haloScale.toFixed(4)})`;
        }

        if (phoneSheenRef.current) {
          const sheenCycle = 5.0 * periodMult;
          const sheenSweep = 1.4 * periodMult;
          const cyclePos = tSec % sheenCycle;
          if (cyclePos <= sheenSweep) {
            const p = cyclePos / sheenSweep;
            const translateX = -120 + p * 400; // -120% -> 280%
            const fade = Math.sin(p * Math.PI);
            phoneSheenRef.current.style.opacity = (fade * 0.42 * loopRamp).toFixed(3);
            phoneSheenRef.current.style.transform = `translate3d(${translateX.toFixed(1)}%, 0px, 0px) skewX(-20deg)`;
          } else {
            phoneSheenRef.current.style.opacity = '0';
          }
        }
      }

      // 2) SWIRL DASHES (7s period, out of phase)
      if (!smoothMode && entered.swirls) {
        const swirlCycle = 7.0 * periodMult;
        if (swirlDash1Ref.current) {
          const p1 = (tSec % swirlCycle) / swirlCycle;
          swirlDash1Ref.current.style.opacity = (0.9 * loopRamp).toFixed(3);
          swirlDash1Ref.current.style.strokeDashoffset = (100 - p1 * 100).toFixed(2);
        }
        if (swirlDash2Ref.current) {
          const p2 = ((tSec + swirlCycle * 0.5) % swirlCycle) / swirlCycle;
          swirlDash2Ref.current.style.opacity = (0.86 * loopRamp).toFixed(3);
          swirlDash2Ref.current.style.strokeDashoffset = (100 - p2 * 100).toFixed(2);
        }
      }

      // 3) 6 ICONS: smooth elliptical / figure-8 orbits ±18px X / ±20px Y, rotate ±6°, scale 1 ↔ 1.07
      let activeIconCount = 0;
      (['tiktok', 'youtube', 'facebook', 'wifi', 'heart', 'like'] as IconId[]).forEach((id) => {
        if (!entered.icons[id]) return;
        activeIconCount += 1;
        const el = iconLoopRefs.current[id];
        if (!el) return;

        const spec = ICON_ORBIT_SPECS[id];
        const omega = (2 * Math.PI) / (spec.period * periodMult);
        const angle = tSec * omega + spec.phase;
        const ox = Math.sin(angle) * (spec.ampX * ampScale);
        const oy = spec.figure8
          ? Math.sin(angle * 2) * (spec.ampY * ampScale)
          : Math.cos(angle) * (spec.ampY * ampScale);
        const rot = Math.sin(angle + 0.8) * (spec.rotAmp * ampScale);
        const breath = 0.5 + 0.5 * Math.sin(angle * 1.15 + 0.4);
        const sc = 1 + breath * (0.07 * ampScale);

        el.style.transform = `translate3d(${ox.toFixed(2)}px, ${oy.toFixed(2)}px, 0px) rotate(${rot.toFixed(
          2
        )}deg) scale(${sc.toFixed(4)})`;
      });

      // 4) STAGGERED ICON BOUNCE + EXPANDING RING (never two bouncing at once)
      if (activeBounce) {
        const elapsed = now - activeBounce.startedAt;
        const bEl = bounceRefs.current[activeBounce.id];
        const rEl = ringRefs.current[activeBounce.id];

        if (elapsed <= bounceDur && bEl) {
          const p = elapsed / bounceDur;
          const peakScale = 1 + 0.22 * ampScale;
          let s = 1;
          if (p < 0.42) {
            const up = easeOutBack(Math.min(1, p / 0.42));
            s = 1 + (peakScale - 1) * up;
          } else {
            const down = 1 - Math.pow(1 - (p - 0.42) / 0.58, 2);
            s = peakScale - (peakScale - 1) * down;
          }
          bEl.style.transform = `scale(${s.toFixed(4)})`;
        } else if (bEl) {
          bEl.style.transform = 'scale(1)';
        }

        if (elapsed <= ringDur && rEl) {
          const p = elapsed / ringDur;
          const easeOut = 1 - Math.pow(1 - p, 2);
          const ringScale = 1 + easeOut * (1.0 * ampScale);
          const ringOpacity = (1 - p) * 0.55;
          rEl.style.opacity = ringOpacity.toFixed(3);
          rEl.style.transform = `scale(${ringScale.toFixed(4)})`;
        } else if (rEl) {
          rEl.style.opacity = '0';
        }

        if (elapsed >= Math.max(bounceDur, ringDur)) {
          if (bEl) bEl.style.transform = '';
          if (rEl) {
            rEl.style.opacity = '0';
            rEl.style.transform = '';
          }
          activeBounce = null;
        }
      }

      if (!activeBounce) {
        for (const id of bounceOrder) {
          if (now >= nextBounceAt[id]) {
            if (entered.icons[id]) {
              activeBounce = { id, startedAt: now };
              const doneAt = now + Math.max(bounceDur, ringDur);
              nextBounceAt[id] = now + bouncePeriods[id];
              for (const other of bounceOrder) {
                if (other !== id && nextBounceAt[other] < doneAt + 220) {
                  nextBounceAt[other] = doneAt + 220;
                }
              }
              break;
            } else {
              nextBounceAt[id] = now + 350;
            }
          }
        }
      }

      // 5) WI-FI 3 BARS SEQUENTIAL LIGHTING (every 2.5s)
      if (entered.icons.wifi) {
        const wifiCycle = 2.5 * periodMult;
        const pos = tSec % wifiCycle;
        // 3 bars sequentially from inner (0) -> middle (1) -> outer (2)
        for (let bIdx = 0; bIdx < 3; bIdx += 1) {
          const barEl = wifiBarRefs.current[bIdx];
          if (!barEl) continue;
          const barStart = bIdx * 0.18 * periodMult;
          const barEnd = barStart + 0.9 * periodMult;
          let opacity = 0.4;
          if (pos >= barStart && pos <= barEnd) {
            const p = (pos - barStart) / (barEnd - barStart);
            opacity = 0.4 + 0.6 * Math.sin(p * Math.PI);
          }
          barEl.style.opacity = opacity.toFixed(3);
        }
      }

      // 6) MICRO-PARTICLES FROM RIGHT EDGE OF PHONE (max 5 pooled, never entering title zone)
      if (!smoothMode) {
        if (entered.phone && now >= nextParticleAt) {
          nextParticleAt = now + particleInterval;
          const slotIdx = nextParticleSlot;
          nextParticleSlot = (nextParticleSlot + 1) % PARTICLE_SLOTS.length;
          const offsets = [
            { x: 1605, y: 485, sway: 14 },
            { x: 1624, y: 525, sway: -12 },
            { x: 1612, y: 455, sway: 13 },
            { x: 1632, y: 505, sway: -14 },
            { x: 1618, y: 472, sway: 11 }
          ];
          const chosen = offsets[slotIdx];
          activeParticles[slotIdx] = {
            slotIdx,
            startX: chosen.x,
            startY: chosen.y,
            swayAmp: chosen.sway * ampScale,
            startedAt: now,
            duration: particleDuration
          };
        }

        for (let i = 0; i < PARTICLE_SLOTS.length; i += 1) {
          const el = particleRefs.current[i];
          const pData = activeParticles[i];
          if (!el) continue;
          if (!pData) {
            el.style.opacity = '0';
            continue;
          }
          const elapsed = now - pData.startedAt;
          if (elapsed >= pData.duration) {
            activeParticles[i] = null;
            el.style.opacity = '0';
            continue;
          }
          const p = elapsed / pData.duration;
          const riseY = -180 * ampScale * p;
          const swayX = Math.sin(p * Math.PI * 2.2) * pData.swayAmp;
          const sc = p < 0.16 ? 0.55 + (p / 0.16) * 0.45 : 1 - Math.max(0, p - 0.6) * 0.35;
          let op = 1;
          if (p < 0.16) {
            op = (p / 0.16) * 0.92;
          } else if (p > 0.56) {
            op = Math.max(0, ((1 - p) / 0.44) * 0.92);
          } else {
            op = 0.92;
          }
          el.style.opacity = op.toFixed(3);
          el.style.transform = `translate3d(${(pData.startX + swayX).toFixed(1)}px, ${(
            pData.startY + riseY
          ).toFixed(1)}px, 0px) scale(${sc.toFixed(3)})`;
        }
      }

      // Emit telemetry for ConsoleView every ~450ms
      if (now - lastStatusEmit >= 450) {
        lastStatusEmit = now;
        emitStatus({
          role: viewerRole,
          running: true,
          phoneActive: entered.phone,
          iconsActive: activeIconCount,
          fps: currentFps,
          ts: Date.now(),
          introDone: true
        });
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
      resetTransforms();
      try {
        statusChannel?.close();
      } catch {
        // ignore
      }
    };
  }, [loopsActive, introSettled, shouldPlayIntro, prefersReducedSystem, isActiveSlide, viewerStaticPreview, viewerRole, smoothMode]);

  const useCustomOuterImageLayout =
    presetId === 'strip-3' || presetId === 'grid-2x2' || presetId === 'bg-blur';

  const parsedTitle = !isEditing && !hasRichTitle ? parseCoverTitle(def.title) : null;

  const iconOrderIndex = (id: IconId) =>
    Math.max(0, COVER_TIMELINE.icons.order.indexOf(id));

  const titleDelay = (slotIndex: number) =>
    COVER_TIMELINE.title.startDelay + slotIndex * COVER_TIMELINE.title.stagger;

  const doneTransition = forceCompleted ? COVER_SNAP_TRANSITION : COVER_INSTANT_TRANSITION;

  const coverBody = (
    <motion.div
      initial={introActive || reducedFadeOnly ? { opacity: 0 } : false}
      animate={{ opacity: 1 }}
      transition={
        introActive
          ? { delay: COVER_TIMELINE.backdrop.delay, duration: COVER_TIMELINE.backdrop.duration, ease: COVER_EASE }
          : reducedFadeOnly
            ? { duration: COVER_TIMELINE.reducedFadeDuration, ease: 'easeOut' }
            : doneTransition
      }
      className="relative h-full w-full overflow-hidden text-[#2B1B12]"
      style={{
        background: 'linear-gradient(108deg, #FDEFD6 0%, #F6DDB0 48%, #E9B876 100%)'
      }}
    >
      {/* LỚP 1 & 2: NỀN + VẦNG SÁNG VÀNG RADIAL MỀM QUANH TRỐNG VÀ ĐIỆN THOẠI */}
      <motion.div
        initial={introActive ? { opacity: 0 } : false}
        animate={{ opacity: 1 }}
        transition={
          introActive
            ? { delay: COVER_TIMELINE.glow.delay, duration: COVER_TIMELINE.glow.duration, ease: COVER_EASE }
            : doneTransition
        }
        className="pointer-events-none absolute inset-0 z-[2]"
        aria-hidden="true"
      >
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(circle 860px at 88% 42%, rgba(255,232,175,0.72) 0%, rgba(242,191,106,0.34) 44%, rgba(233,184,118,0) 76%)'
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(circle 480px at 64% 52%, rgba(255,244,214,0.76) 0%, rgba(246,214,148,0.34) 45%, rgba(246,221,176,0) 78%)'
          }}
        />
      </motion.div>

      {/* LỚP 3: CHIM LẠC & MÂY VÀNG NHẠT (outer opacity entrance 2.8s, inner drift loop after ~3s) */}
      <motion.div
        initial={introActive ? { opacity: 0 } : false}
        animate={{ opacity: 1 }}
        transition={
          introActive
            ? { delay: COVER_TIMELINE.sky.delay, duration: COVER_TIMELINE.sky.duration, ease: COVER_EASE }
            : doneTransition
        }
        className="pointer-events-none absolute inset-0 z-[3]"
        aria-hidden="true"
      >
        <div
          className={`absolute top-[22px] left-[970px] w-[320px] opacity-[0.20] ${
            slideLive ? 'animate-bia-sky-drift' : ''
          }`}
          style={
            {
              '--bia-sky-dur': '26s',
              '--bia-sky-delay': '-4s',
              animationPlayState: loopsActive ? 'running' : 'paused'
            } as React.CSSProperties
          }
        >
          {cloud1ImgErr ? (
            <FallbackCloudSvg />
          ) : (
            <img
              src={CLOUD_PRIMARY_SRC}
              alt=""
              draggable={false}
              decoding="async"
              onError={() => setCloud1ImgErr(true)}
              className="block h-auto w-full object-contain select-none"
            />
          )}
        </div>

        <div
          className={`absolute top-[88px] left-[1320px] w-[250px] opacity-[0.20] ${
            slideLive ? 'animate-bia-sky-drift' : ''
          }`}
          style={
            {
              '--bia-sky-dur': '30s',
              '--bia-sky-delay': '-12s',
              animationPlayState: loopsActive ? 'running' : 'paused'
            } as React.CSSProperties
          }
        >
          {cloud2ImgErr ? (
            <FallbackCloudSvg />
          ) : (
            <img
              src={CLOUD_SECONDARY_SRC}
              alt=""
              draggable={false}
              decoding="async"
              onError={() => setCloud2ImgErr(true)}
              className="block h-auto w-full object-contain select-none"
            />
          )}
        </div>

        <div
          className={`absolute top-[34px] left-[975px] w-[205px] opacity-[0.28] ${
            slideLive ? 'animate-bia-sky-drift' : ''
          }`}
          style={
            {
              '--bia-sky-dur': '22s',
              '--bia-sky-delay': '0s',
              animationPlayState: loopsActive ? 'running' : 'paused'
            } as React.CSSProperties
          }
        >
          {birdImgErr ? (
            <FallbackLacBirdSvg />
          ) : (
            <img
              src={CHIM_LAC_SRC}
              alt=""
              draggable={false}
              decoding="async"
              onError={() => setBirdImgErr(true)}
              className="block h-auto w-full object-contain select-none"
            />
          )}
        </div>
      </motion.div>

      {/* LỚP 4: ĐĨA TRỐNG ĐỎ NÂU SẪM #5B1A12 + TRỐNG ĐỒNG (outer slide+fade 0.2s, inner spin after ~3s) */}
      {presetId !== 'grid-2x2' && presetId !== 'strip-3' && (
        <motion.div
          layout={Boolean(drumLayoutId) && !prefersReducedSystem && !instantCompleted}
          layoutId={!prefersReducedSystem ? drumLayoutId : undefined}
          initial={introActive ? { x: COVER_TIMELINE.drum.fromX, opacity: 0 } : false}
          animate={{ x: 0, opacity: 1 }}
          transition={
            introActive
              ? {
                  duration: COVER_TIMELINE.drum.duration,
                  delay: COVER_TIMELINE.drum.delay,
                  ease: COVER_EASE,
                  layout: { duration: MOTION_TOKENS.duration.slow, ease: COVER_EASE }
                }
              : {
                  ...doneTransition,
                  layout: { duration: MOTION_TOKENS.duration.slow, ease: COVER_EASE }
                }
          }
          style={{
            left: '88%',
            top: '42%',
            width: 1500,
            height: 1500,
            marginLeft: -750,
            marginTop: -750
          }}
          className="pointer-events-none absolute z-[4]"
          aria-hidden="true"
        >
          <div
            className="absolute -inset-6 rounded-full opacity-70"
            style={{
              background:
                'radial-gradient(circle, rgba(200,150,62,0) 47%, rgba(255,222,148,0.62) 50%, rgba(200,150,62,0) 56%)'
            }}
          />

          <div
            className="absolute inset-[16px] rounded-full shadow-[0_24px_72px_rgba(91,26,18,0.42)]"
            style={{
              background:
                'radial-gradient(circle, #712217 0%, #5B1A12 68%, #47130D 94%, rgba(91,26,18,0.92) 100%)',
              border: '3px solid rgba(227,180,98,0.65)'
            }}
          />

          {drumImgErr ? (
            <div
              className="animate-bia-drum-spin relative h-full w-full p-4"
              style={{
                animationPlayState: loopsActive ? 'running' : 'paused',
                filter: 'brightness(0.88) contrast(0.92)'
              }}
            >
              <FallbackDrumSvg />
            </div>
          ) : (
            <img
              src={DRUM_SRC}
              alt=""
              draggable={false}
              decoding="async"
              onError={() => setDrumImgErr(true)}
              style={{
                animationPlayState: loopsActive ? 'running' : 'paused',
                filter: 'brightness(0.88) contrast(0.92)'
              }}
              className="animate-bia-drum-spin pointer-events-none relative block h-full w-full object-contain select-none"
            />
          )}
        </motion.div>
      )}

      {/* LỚP 5: VỆT SÁNG XOÁY VÀNG QUANH ĐIỆN THOẠI + HAI VỆT CHẠY SÁNG rAF 7s */}
      {!smoothMode && (
      <div className="pointer-events-none absolute inset-0 z-[5]" aria-hidden="true">
        <svg viewBox="0 0 1920 1080" className="h-full w-full" fill="none">
          <defs>
            <linearGradient id="bia-swirl-gold-1" x1="1060" y1="670" x2="1880" y2="290" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#C8963E" stopOpacity="0.35" />
              <stop offset="45%" stopColor="#FFE8A3" stopOpacity="0.95" />
              <stop offset="100%" stopColor="#C8963E" stopOpacity="0.18" />
            </linearGradient>
            <linearGradient id="bia-swirl-gold-2" x1="1080" y1="220" x2="1860" y2="620" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#FFE8A3" stopOpacity="0.25" />
              <stop offset="50%" stopColor="#F5C76B" stopOpacity="0.9" />
              <stop offset="100%" stopColor="#C8963E" stopOpacity="0.15" />
            </linearGradient>
            <filter id="bia-swirl-blur" x="-10%" y="-10%" width="120%" height="120%">
              <feGaussianBlur stdDeviation="4" />
            </filter>
          </defs>

          <g opacity="0.7">
            <g filter="url(#bia-swirl-blur)">
              <motion.path
                d="M 1070 650 C 1150 835, 1455 865, 1630 685 C 1745 560, 1815 430, 1900 315"
                stroke="url(#bia-swirl-gold-1)"
                strokeWidth="14"
                strokeLinecap="round"
                pathLength={1}
                initial={introActive ? { strokeDasharray: 1, strokeDashoffset: 1, opacity: 0 } : false}
                animate={{ strokeDasharray: 1, strokeDashoffset: 0, opacity: 1 }}
                transition={
                  introActive
                    ? { delay: COVER_TIMELINE.swirls.delay, duration: COVER_TIMELINE.swirls.duration, ease: COVER_EASE }
                    : doneTransition
                }
              />
              <motion.path
                d="M 1110 295 C 1195 140, 1475 135, 1645 305 C 1750 415, 1825 520, 1905 605"
                stroke="url(#bia-swirl-gold-2)"
                strokeWidth="12"
                strokeLinecap="round"
                pathLength={1}
                initial={introActive ? { strokeDasharray: 1, strokeDashoffset: 1, opacity: 0 } : false}
                animate={{ strokeDasharray: 1, strokeDashoffset: 0, opacity: 1 }}
                transition={
                  introActive
                    ? {
                        delay: COVER_TIMELINE.swirls.delay + COVER_TIMELINE.swirls.stagger,
                        duration: COVER_TIMELINE.swirls.duration,
                        ease: COVER_EASE
                      }
                    : doneTransition
                }
              />
            </g>

            <motion.path
              d="M 1070 650 C 1150 835, 1455 865, 1630 685 C 1745 560, 1815 430, 1900 315"
              stroke="url(#bia-swirl-gold-1)"
              strokeWidth="4.5"
              strokeLinecap="round"
              pathLength={1}
              initial={introActive ? { strokeDasharray: 1, strokeDashoffset: 1, opacity: 0 } : false}
              animate={{ strokeDasharray: 1, strokeDashoffset: 0, opacity: 1 }}
              transition={
                introActive
                  ? { delay: COVER_TIMELINE.swirls.delay, duration: COVER_TIMELINE.swirls.duration, ease: COVER_EASE }
                  : doneTransition
              }
            />
            <motion.path
              d="M 1110 295 C 1195 140, 1475 135, 1645 305 C 1750 415, 1825 520, 1905 605"
              stroke="url(#bia-swirl-gold-2)"
              strokeWidth="4"
              strokeLinecap="round"
              pathLength={1}
              initial={introActive ? { strokeDasharray: 1, strokeDashoffset: 1, opacity: 0 } : false}
              animate={{ strokeDasharray: 1, strokeDashoffset: 0, opacity: 1 }}
              transition={
                introActive
                  ? {
                      delay: COVER_TIMELINE.swirls.delay + COVER_TIMELINE.swirls.stagger,
                      duration: COVER_TIMELINE.swirls.duration,
                      ease: COVER_EASE
                    }
                  : doneTransition
              }
            />
            <motion.path
              d="M 1095 495 C 1205 305, 1485 265, 1675 405 C 1775 480, 1840 465, 1910 420"
              stroke="url(#bia-swirl-gold-1)"
              strokeWidth="3"
              strokeLinecap="round"
              pathLength={1}
              initial={introActive ? { strokeDasharray: 1, strokeDashoffset: 1, opacity: 0 } : false}
              animate={{ strokeDasharray: 1, strokeDashoffset: 0, opacity: 1 }}
              onAnimationComplete={() => {
                enteredRef.current.swirls = true;
              }}
              transition={
                introActive
                  ? {
                      delay: COVER_TIMELINE.swirls.delay + COVER_TIMELINE.swirls.stagger * 2,
                      duration: COVER_TIMELINE.swirls.duration,
                      ease: COVER_EASE
                    }
                  : doneTransition
              }
            />

            <path
              ref={swirlDash1Ref}
              d="M 1070 650 C 1150 835, 1455 865, 1630 685 C 1745 560, 1815 430, 1900 315"
              stroke="#FFF5CC"
              strokeWidth="6"
              strokeLinecap="round"
              pathLength={100}
              strokeDasharray="16 84"
              style={{ opacity: 0 }}
            />
            <path
              ref={swirlDash2Ref}
              d="M 1110 295 C 1195 140, 1475 135, 1645 305 C 1750 415, 1825 520, 1905 605"
              stroke="#FFF2B8"
              strokeWidth="5.5"
              strokeLinecap="round"
              pathLength={100}
              strokeDasharray="16 84"
              style={{ opacity: 0 }}
            />
          </g>
        </svg>
      </div>
      )}

      {/* LỚP 6: ĐIỆN THOẠI 3 LỚP TÁCH BIỆT ([Định vị] -> [Entrance motion] -> [rAF loop]) */}
      <div
        className="pointer-events-none absolute z-[6]"
        style={{
          left: 1118,
          top: 128,
          width: 542,
          height: 813,
          perspective: smoothMode ? undefined : '1400px'
        }}
        aria-hidden="true"
      >
        <motion.div
          initial={
            introActive
              ? { y: COVER_TIMELINE.phone.fromY, scale: COVER_TIMELINE.phone.fromScale, opacity: 0 }
              : false
          }
          animate={{ y: 0, scale: 1, opacity: 1 }}
          onAnimationComplete={() => {
            enteredRef.current.phone = true;
          }}
          transition={
            introActive
              ? {
                  delay: COVER_TIMELINE.phone.delay,
                  duration: COVER_TIMELINE.phone.duration,
                  ease: COVER_EASE
                }
              : doneTransition
          }
          className="relative h-full w-full"
        >
          {/* Quầng vàng viền điện thoại thở opacity 0.45 ↔ 0.85 (4.5s) */}
          <div
            ref={phoneHaloRef}
            className="absolute -inset-12 rounded-full blur-2xl"
            style={{
              opacity: 0.62,
              background:
                'radial-gradient(ellipse 58% 68% at 54% 48%, rgba(255,226,148,0.9) 0%, rgba(226,174,84,0.48) 48%, rgba(200,150,62,0) 76%)'
            }}
          />

          {/* Bóng đổ mềm phía sau điện thoại */}
          <div
            className="absolute inset-x-10 bottom-2 h-14 rounded-full blur-xl"
            style={{ background: 'rgba(43, 27, 18, 0.34)' }}
          />

          {/* Lớp 3: CHỈ dành cho chuyển động lặp rAF (trôi ±16px, rotateY ±5°, rotateX ±3°, rotateZ ±1.5°) */}
          <div
            ref={phoneLoopRef}
            className="relative h-full w-full"
            style={{
              willChange: loopsActive ? 'transform' : undefined,
              transformStyle: smoothMode ? undefined : 'preserve-3d'
            }}
          >
            {phoneImgErr ? (
              <FallbackPhoneSvg />
            ) : (
              <img
                src={PHONE_SRC}
                alt="Điện thoại trình chiếu video Văn Miếu – Quốc Tử Giám"
                draggable={false}
                decoding="async"
                onError={() => setPhoneImgErr(true)}
                style={{
                  filter: 'drop-shadow(0 24px 36px rgba(43, 27, 18, 0.34))'
                }}
                className="pointer-events-none block h-full w-full object-contain select-none"
              />
            )}

            {/* Clip SVG đúng khung màn hình nghiêng để quét vệt sáng chéo (opacity ≤ 0.45, screen, mỗi 5s mất 1.4s) */}
            {!phoneImgErr && (
              <>
                <svg width="0" height="0" className="absolute">
                  <defs>
                    <clipPath id="bia-phone-screen-clip" clipPathUnits="objectBoundingBox">
                      <path d="M 0.435 0.032 Q 0.455 0.024 0.495 0.029 L 0.905 0.088 Q 0.945 0.095 0.938 0.140 L 0.655 0.915 Q 0.640 0.955 0.595 0.950 L 0.145 0.885 Q 0.105 0.878 0.118 0.832 Z" />
                    </clipPath>
                  </defs>
                </svg>
                <div
                  className="pointer-events-none absolute inset-0 overflow-hidden"
                  style={{
                    clipPath: 'url(#bia-phone-screen-clip)'
                  }}
                >
                  <div
                    ref={phoneSheenRef}
                    className="absolute inset-y-0 left-0 w-[44%]"
                    style={{
                      opacity: 0,
                      background:
                        'linear-gradient(108deg, rgba(255,255,255,0) 0%, rgba(255,250,224,0.36) 48%, rgba(255,232,163,0.22) 60%, rgba(255,255,255,0) 100%)'
                    }}
                  />
                </div>
              </>
            )}
          </div>
        </motion.div>
      </div>

      {/* LỚP 7: 6 BIỂU TƯỢNG BAY QUANH ĐIỆN THOẠI (Mỗi icon 3 lớp tách biệt + khoảng cách ≥ 30px + hạt nhỏ rAF) */}
      <div className="pointer-events-none absolute inset-0 z-[7]" aria-hidden="true">
        {/* 1. TikTok (~110px) góc trên trái điện thoại, cách chữ ≥ 120px */}
        <div className="absolute" style={{ left: 1020, top: 100, width: 110, height: 110 }}>
          <motion.div
            initial={introActive ? { scale: COVER_TIMELINE.icons.fromScale, opacity: 0 } : false}
            animate={{ scale: 1, opacity: 1 }}
            onAnimationComplete={() => {
              enteredRef.current.icons.tiktok = true;
            }}
            transition={
              introActive
                ? {
                    delay:
                      COVER_TIMELINE.icons.startDelay +
                      iconOrderIndex('tiktok') * COVER_TIMELINE.icons.stagger,
                    duration: COVER_TIMELINE.icons.duration,
                    ease: COVER_ICON_POP_EASE
                  }
                : doneTransition
            }
            className="h-full w-full"
          >
            <div
              ref={(el) => {
                iconLoopRefs.current.tiktok = el;
              }}
              className="relative flex h-full w-full items-center justify-center"
              style={{ willChange: loopsActive ? 'transform' : undefined }}
            >
              <span
                ref={(el) => {
                  ringRefs.current.tiktok = el;
                }}
                className="pointer-events-none absolute inset-1 rounded-[24px] border-2 border-[#FFF3C9]"
                style={{ opacity: 0 }}
              />
              <div
                ref={(el) => {
                  bounceRefs.current.tiktok = el;
                }}
                className="flex h-full w-full items-center justify-center"
              >
                {tiktokImgErr ? (
                  <div className="h-[110px] w-[110px] overflow-hidden rounded-[22px] shadow-[0_14px_26px_rgba(43,27,18,0.24)]">
                    <FallbackTikTokSvg />
                  </div>
                ) : (
                  <img
                    src={TIKTOK_SRC}
                    alt=""
                    draggable={false}
                    decoding="async"
                    onError={() => setTiktokImgErr(true)}
                    style={{
                      transform: 'scale(1.66)',
                      filter: 'drop-shadow(0 12px 20px rgba(43, 27, 18, 0.24))'
                    }}
                    className="block h-[110px] w-[110px] object-contain select-none"
                  />
                )}
              </div>
            </div>
          </motion.div>
        </div>

        {/* 2. YouTube (~120px) giữa trái điện thoại, giữ nguyên logo ▶, cách chữ ≥ 120px */}
        <div className="absolute" style={{ left: 1018, top: 306, width: 120, height: 85 }}>
          <motion.div
            initial={introActive ? { scale: COVER_TIMELINE.icons.fromScale, opacity: 0 } : false}
            animate={{ scale: 1, opacity: 1 }}
            onAnimationComplete={() => {
              enteredRef.current.icons.youtube = true;
            }}
            transition={
              introActive
                ? {
                    delay:
                      COVER_TIMELINE.icons.startDelay +
                      iconOrderIndex('youtube') * COVER_TIMELINE.icons.stagger,
                    duration: COVER_TIMELINE.icons.duration,
                    ease: COVER_ICON_POP_EASE
                  }
                : doneTransition
            }
            className="h-full w-full"
          >
            <div
              ref={(el) => {
                iconLoopRefs.current.youtube = el;
              }}
              className="relative flex h-full w-full items-center justify-center"
              style={{ willChange: loopsActive ? 'transform' : undefined }}
            >
              <span
                ref={(el) => {
                  ringRefs.current.youtube = el;
                }}
                className="pointer-events-none absolute inset-0 rounded-[22px] border-2 border-[#FFD2C8]"
                style={{ opacity: 0 }}
              />
              <div
                ref={(el) => {
                  bounceRefs.current.youtube = el;
                }}
                className="flex h-full w-full items-center justify-center"
              >
                {youtubeImgErr ? (
                  <div className="h-[85px] w-[120px] overflow-hidden rounded-[22px] shadow-[0_14px_26px_rgba(43,27,18,0.24)]">
                    <FallbackYouTubeSvg />
                  </div>
                ) : (
                  <img
                    src={YOUTUBE_SRC}
                    alt=""
                    draggable={false}
                    decoding="async"
                    onError={() => setYoutubeImgErr(true)}
                    style={{
                      filter: 'drop-shadow(0 12px 20px rgba(43, 27, 18, 0.24))'
                    }}
                    className="block h-[240px] w-[240px] max-w-none shrink-0 object-contain select-none"
                  />
                )}
              </div>
            </div>
          </motion.div>
        </div>

        {/* 3. Facebook (~110px) dưới trái điện thoại, cách chữ ≥ 120px */}
        <div className="absolute" style={{ left: 1018, top: 500, width: 110, height: 110 }}>
          <motion.div
            initial={introActive ? { scale: COVER_TIMELINE.icons.fromScale, opacity: 0 } : false}
            animate={{ scale: 1, opacity: 1 }}
            onAnimationComplete={() => {
              enteredRef.current.icons.facebook = true;
            }}
            transition={
              introActive
                ? {
                    delay:
                      COVER_TIMELINE.icons.startDelay +
                      iconOrderIndex('facebook') * COVER_TIMELINE.icons.stagger,
                    duration: COVER_TIMELINE.icons.duration,
                    ease: COVER_ICON_POP_EASE
                  }
                : doneTransition
            }
            className="h-full w-full"
          >
            <div
              ref={(el) => {
                iconLoopRefs.current.facebook = el;
              }}
              className="relative h-full w-full"
              style={{ willChange: loopsActive ? 'transform' : undefined }}
            >
              <span
                ref={(el) => {
                  ringRefs.current.facebook = el;
                }}
                className="pointer-events-none absolute inset-0 rounded-[22px] border-2 border-[#C7E4FF]"
                style={{ opacity: 0 }}
              />
              <div
                ref={(el) => {
                  bounceRefs.current.facebook = el;
                }}
                className="h-full w-full overflow-hidden rounded-[22px] shadow-[0_14px_26px_rgba(43,27,18,0.24)]"
              >
                {facebookImgErr ? (
                  <FallbackFacebookSvg />
                ) : (
                  <img
                    src={FACEBOOK_SRC}
                    alt=""
                    draggable={false}
                    decoding="async"
                    onError={() => setFacebookImgErr(true)}
                    className="block h-full w-full scale-[1.04] object-cover select-none"
                  />
                )}
              </div>
            </div>
          </motion.div>
        </div>

        {/* 4. Wi-Fi kem/trắng (~90px): 3 vạch sáng lần lượt mỗi 2.5s */}
        <div className="absolute" style={{ left: 1215, top: 24, width: 90, height: 90 }}>
          <motion.div
            initial={introActive ? { scale: COVER_TIMELINE.icons.fromScale, opacity: 0 } : false}
            animate={{ scale: 1, opacity: 1 }}
            onAnimationComplete={() => {
              enteredRef.current.icons.wifi = true;
            }}
            transition={
              introActive
                ? {
                    delay:
                      COVER_TIMELINE.icons.startDelay +
                      iconOrderIndex('wifi') * COVER_TIMELINE.icons.stagger,
                    duration: COVER_TIMELINE.icons.duration,
                    ease: COVER_ICON_POP_EASE
                  }
                : doneTransition
            }
            className="h-full w-full"
          >
            <div
              ref={(el) => {
                iconLoopRefs.current.wifi = el;
              }}
              className="flex h-full w-full items-center justify-center rounded-[22px] border border-[#E5C994] bg-[#FFF8EB] shadow-[0_14px_26px_rgba(43,27,18,0.2)]"
              style={{ willChange: loopsActive ? 'transform' : undefined }}
            >
              <svg viewBox="0 0 64 64" className="h-[56px] w-[56px]" fill="none">
                <path
                  ref={(el) => {
                    wifiBarRefs.current[2] = el;
                  }}
                  d="M 10 26 C 22 14, 42 14, 54 26"
                  stroke="#1F7A7A"
                  strokeWidth="5.2"
                  strokeLinecap="round"
                />
                <path
                  ref={(el) => {
                    wifiBarRefs.current[1] = el;
                  }}
                  d="M 18 35 C 26 27, 38 27, 46 35"
                  stroke="#C8963E"
                  strokeWidth="5"
                  strokeLinecap="round"
                />
                <path
                  ref={(el) => {
                    wifiBarRefs.current[0] = el;
                  }}
                  d="M 26 44 C 29.5 40.5, 34.5 40.5, 38 44"
                  stroke="#1F7A7A"
                  strokeWidth="4.8"
                  strokeLinecap="round"
                />
                <circle cx="32" cy="51" r="4" fill="#B3261E" />
              </svg>
            </div>
          </motion.div>
        </div>

        {/* 5. Bong bóng tim đỏ (~100px) góc trên phải điện thoại */}
        <div className="absolute" style={{ left: 1696, top: 38, width: 100, height: 100 }}>
          <motion.div
            initial={introActive ? { scale: COVER_TIMELINE.icons.fromScale, opacity: 0 } : false}
            animate={{ scale: 1, opacity: 1 }}
            onAnimationComplete={() => {
              enteredRef.current.icons.heart = true;
            }}
            transition={
              introActive
                ? {
                    delay:
                      COVER_TIMELINE.icons.startDelay +
                      iconOrderIndex('heart') * COVER_TIMELINE.icons.stagger,
                    duration: COVER_TIMELINE.icons.duration,
                    ease: COVER_ICON_POP_EASE
                  }
                : doneTransition
            }
            className="h-full w-full"
          >
            <div
              ref={(el) => {
                iconLoopRefs.current.heart = el;
              }}
              className="relative h-full w-full"
              style={{ willChange: loopsActive ? 'transform' : undefined }}
            >
              <span
                ref={(el) => {
                  ringRefs.current.heart = el;
                }}
                className="pointer-events-none absolute inset-0 rounded-[22px] border-2 border-[#FFD1CE]"
                style={{ opacity: 0 }}
              />
              <div
                ref={(el) => {
                  bounceRefs.current.heart = el;
                }}
                className="relative flex h-full w-full items-center justify-center rounded-[22px] bg-gradient-to-br from-[#F0483E] to-[#B3261E] shadow-[0_16px_28px_rgba(91,26,18,0.28)]"
              >
                <span
                  className="absolute -bottom-1.5 left-3.5 h-4 w-4 rotate-45 rounded-[3px] bg-[#C62B22]"
                  aria-hidden="true"
                />
                <svg viewBox="0 0 64 64" className="relative z-10 h-[52px] w-[52px]" fill="none">
                  <path
                    d="M 32 52 C 32 52, 10 38, 10 22.5 C 10 15.2, 15.8 10, 22.5 10 C 26.8 10, 30.3 12.2, 32 15.4 C 33.7 12.2, 37.2 10, 41.5 10 C 48.2 10, 54 15.2, 54 22.5 C 54 38, 32 52, 32 52 Z"
                    fill="#FFFFFF"
                  />
                </svg>
              </div>
            </div>
          </motion.div>
        </div>

        {/* 6. Bong bóng like xanh (~95px) góc dưới phải điện thoại */}
        <div className="absolute" style={{ left: 1742, top: 712, width: 95, height: 95 }}>
          <motion.div
            initial={introActive ? { scale: COVER_TIMELINE.icons.fromScale, opacity: 0 } : false}
            animate={{ scale: 1, opacity: 1 }}
            onAnimationComplete={() => {
              enteredRef.current.icons.like = true;
            }}
            transition={
              introActive
                ? {
                    delay:
                      COVER_TIMELINE.icons.startDelay +
                      iconOrderIndex('like') * COVER_TIMELINE.icons.stagger,
                    duration: COVER_TIMELINE.icons.duration,
                    ease: COVER_ICON_POP_EASE
                  }
                : doneTransition
            }
            className="h-full w-full"
          >
            <div
              ref={(el) => {
                iconLoopRefs.current.like = el;
              }}
              className="relative h-full w-full"
              style={{ willChange: loopsActive ? 'transform' : undefined }}
            >
              <span
                ref={(el) => {
                  ringRefs.current.like = el;
                }}
                className="pointer-events-none absolute inset-0 rounded-[22px] border-2 border-[#B9ECEC]"
                style={{ opacity: 0 }}
              />
              <div
                ref={(el) => {
                  bounceRefs.current.like = el;
                }}
                className="relative flex h-full w-full items-center justify-center rounded-[22px] bg-gradient-to-br from-[#2B8A8A] to-[#1F6A7A] shadow-[0_16px_28px_rgba(31,64,74,0.28)]"
              >
                <span
                  className="absolute -bottom-1.5 left-3.5 h-4 w-4 rotate-45 rounded-[3px] bg-[#216E7C]"
                  aria-hidden="true"
                />
                <svg viewBox="0 0 64 64" className="relative z-10 h-[50px] w-[50px]" fill="none">
                  <rect x="12" y="28" width="10" height="24" rx="3" fill="#FFFFFF" />
                  <path
                    d="M 26 28 L 32.5 12.5 C 33.8 9.8 38.2 10.6 38.5 13.6 L 39 23 H 49.5 C 52.8 23 55.2 26.2 54.4 29.4 L 50.6 46.4 C 50 49.1 47.6 51 44.8 51 H 26 V 28 Z"
                    fill="#FFFFFF"
                  />
                </svg>
              </div>
            </div>
          </motion.div>
        </div>

        {/* 5 hạt tim (#E94B5A) / like (#2E6FD9) tái sử dụng, nổi từ mép phải điện thoại mỗi 2s */}
        {!smoothMode && PARTICLE_SLOTS.map((slot, idx) => (
          <div
            key={idx}
            ref={(el) => {
              particleRefs.current[idx] = el;
            }}
            className="pointer-events-none absolute top-0 left-0"
            style={{
              width: slot.size,
              height: slot.size,
              opacity: 0
            }}
          >
            {slot.kind === 'heart' ? (
              <svg viewBox="0 0 32 32" className="h-full w-full drop-shadow-[0_4px_8px_rgba(233,75,90,0.28)]" fill="none">
                <path
                  d="M 16 27 C 16 27, 4 19.5, 4 11 C 4 7.2, 7.1 4.5, 10.8 4.5 C 13.1 4.5, 15 5.8, 16 7.6 C 17 5.8, 18.9 4.5, 21.2 4.5 C 24.9 4.5, 28 7.2, 28 11 C 28 19.5, 16 27, 16 27 Z"
                  fill="#E94B5A"
                />
              </svg>
            ) : (
              <svg viewBox="0 0 32 32" className="h-full w-full drop-shadow-[0_4px_8px_rgba(46,111,217,0.28)]" fill="none">
                <rect x="5" y="14" width="5" height="13" rx="1.8" fill="#2E6FD9" />
                <path
                  d="M 12.5 14 L 16 6 C 16.7 4.6, 19 5, 19.2 6.6 L 19.4 11.5 H 25 C 26.7 11.5, 28 13.2, 27.5 14.9 L 25.5 24.2 C 25.2 25.7, 23.9 26.8, 22.3 26.8 H 12.5 V 14 Z"
                  fill="#2E6FD9"
                />
              </svg>
            )}
          </div>
        ))}
      </div>

      {/* LỚP 8: BÓNG MỜ ĐÌNH CHÙA */}
      <motion.div
        initial={introActive ? { opacity: 0, y: COVER_TIMELINE.temple.fromY } : false}
        animate={{ opacity: 1, y: 0 }}
        transition={
          introActive
            ? { delay: COVER_TIMELINE.temple.delay, duration: COVER_TIMELINE.temple.duration, ease: COVER_EASE }
            : doneTransition
        }
        style={{ left: 895, bottom: 72, width: 245, height: 108 }}
        className="pointer-events-none absolute z-[8]"
        aria-hidden="true"
      >
        <svg viewBox="0 0 560 190" className="h-full w-full opacity-35" fill="none">
          <path
            d="M 38 188 L 38 140 L 18 140 C 32 130, 62 114, 96 98 L 76 98 C 98 84, 134 62, 176 42 L 176 28 L 194 28 L 194 42 C 236 62, 272 84, 294 98 L 274 98 C 308 114, 338 130, 352 140 L 332 140 L 332 188 Z"
            fill="#D9BE96"
          />
          <path
            d="M 358 188 L 358 138 L 344 138 C 362 126, 388 108, 422 86 L 408 86 C 426 70, 444 50, 456 30 C 468 50, 486 70, 504 86 L 490 86 C 516 104, 536 122, 548 138 L 534 138 L 534 188 Z"
            fill="#D9BE96"
          />
          <path
            d="M 16 140 Q 96 108 185 44 Q 274 108 354 140"
            stroke="#C7A77A"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </svg>
      </motion.div>

      {/* LỚP 9: SÓNG XANH NGỌC SVG (dâng nhẹ từ 0.3s) */}
      <motion.div
        initial={introActive ? { opacity: 0, y: COVER_TIMELINE.wave.fromY } : false}
        animate={{ opacity: 1, y: 0 }}
        transition={
          introActive
            ? { delay: COVER_TIMELINE.wave.delay, duration: COVER_TIMELINE.wave.duration, ease: COVER_EASE }
            : doneTransition
        }
        className="pointer-events-none absolute right-0 bottom-0 left-0 z-[9] h-[98px] w-full"
        aria-hidden="true"
      >
        <svg viewBox="0 0 1920 120" preserveAspectRatio="none" className="h-full w-full" fill="none">
          <path
            d="M 0 54 C 240 16, 460 88, 740 46 C 1020 4, 1240 76, 1520 38 C 1710 14, 1835 34, 1920 50 L 1920 120 L 0 120 Z"
            fill="#2F9A8F"
            opacity="0.6"
          />
          <path
            d="M 0 54 C 240 16, 460 88, 740 46 C 1020 4, 1240 76, 1520 38 C 1710 14, 1835 34, 1920 50"
            stroke="#C8963E"
            strokeWidth="2.4"
            vectorEffect="non-scaling-stroke"
            opacity="0.8"
          />
          <path
            d="M 0 74 C 260 36, 520 102, 820 62 C 1100 26, 1360 94, 1640 58 C 1765 42, 1855 58, 1920 72 L 1920 120 L 0 120 Z"
            fill="#1F7A7A"
            opacity="0.9"
          />
        </svg>
      </motion.div>

      {/* LỚP 12 (TRÊN CÙNG): NHÃN TRÊN CÙNG BÊN TRÁI (x 80, y 56, trượt từ trái 1.0s) */}
      <motion.div
        initial={introActive ? { x: COVER_TIMELINE.seal.fromX, opacity: 0 } : false}
        animate={{ x: 0, opacity: 1 }}
        transition={
          introActive
            ? { delay: COVER_TIMELINE.seal.delay, duration: COVER_TIMELINE.seal.duration, ease: COVER_EASE }
            : doneTransition
        }
        className="absolute top-[56px] left-[80px] z-[12] flex items-center gap-5"
      >
        <svg
          viewBox="0 0 140 58"
          className="h-[58px] w-[140px] shrink-0 drop-shadow-[0_4px_10px_rgba(179,38,30,0.22)]"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M 3 5 L 116 5 L 136 29 L 116 53 L 3 53 Z"
            fill="#B3261E"
            stroke="#C8963E"
            strokeWidth="2.5"
          />
          <path
            d="M 10 11 L 112 11 M 10 47 L 112 47"
            stroke="#F6D47A"
            strokeWidth="1.2"
            strokeOpacity="0.65"
          />
          <polygon
            points="65,13 69.5,24.5 82,24.5 72,31.5 75.8,43 65,36 54.2,43 58,31.5 48,24.5 60.5,24.5"
            fill="#FDE047"
            stroke="#C8963E"
            strokeWidth="0.9"
          />
        </svg>

        <div className="inline-flex items-center rounded-sm border-2 border-[#B3261E] bg-[#FFF8EB]/75 px-5 py-0.5 text-[#B3261E] shadow-xs">
          <span className="font-display text-[40px] leading-[1.18] font-bold tracking-wider">
            {renderEditable(
              'sealLabel',
              def.sealLabel,
              sealMaxLen,
              (p, f) => commitField('sealLabel', p, f),
              { singleLine: true, allowFormat: false, ariaLabel: 'Nhãn con dấu Slide 1' }
            )}
          </span>
        </div>
      </motion.div>

      {/* LỚP 10: KHỐI TIÊU ĐỀ BÊN TRÁI (x 104 đến ≤ 880, căn giữa dọc giữa MỞ ĐỀ +50px và thanh nhóm -90px, cách icon ≥ 120px) */}
      <div
        className="absolute z-[10] flex items-center"
        style={{ left: 104, top: 164, width: 776, height: 698 }}
      >
        <motion.h1
          layout={Boolean(heroTitleLayoutId) && !prefersReducedSystem && !instantCompleted}
          layoutId={!prefersReducedSystem ? heroTitleLayoutId : undefined}
          transition={{ layout: { duration: MOTION_TOKENS.duration.slow, ease: COVER_EASE } }}
          className="font-display w-full font-bold text-[#2B1B12]"
        >
          {parsedTitle ? (
            <span className="flex flex-col items-start">
              {/* a) "Công nghệ số và mạng xã hội –" 66px, line-height 1.35 */}
              <motion.span
                initial={
                  introActive
                    ? { opacity: 0, y: COVER_TIMELINE.title.fromY, clipPath: TITLE_CLIP_HIDDEN }
                    : false
                }
                animate={
                  shouldPlayIntro
                    ? { opacity: 1, y: 0, clipPath: TITLE_CLIP_VISIBLE }
                    : { opacity: 1, y: 0 }
                }
                transition={
                  introActive
                    ? { delay: titleDelay(0), duration: COVER_TIMELINE.title.duration, ease: COVER_EASE }
                    : doneTransition
                }
                className="block max-w-[760px] text-[66px] leading-[1.35] font-bold tracking-[0.005em] text-[#2B1B12]"
              >
                {parsedTitle.prefix}
              </motion.span>

              {/* b) “Bệ phóng” 128px, line-height 1.3 + mũi tên ↑ + vòng tròn "hay" 104px nền đặc rõ nét */}
              <span className="relative z-20 mt-[-10px] flex max-w-[776px] flex-nowrap items-center whitespace-nowrap">
                <motion.span
                  initial={
                    introActive
                      ? { opacity: 0, y: COVER_TIMELINE.title.fromY, clipPath: TITLE_CLIP_HIDDEN }
                      : false
                  }
                  animate={
                    shouldPlayIntro
                      ? { opacity: 1, y: 0, clipPath: TITLE_CLIP_VISIBLE }
                      : { opacity: 1, y: 0 }
                  }
                  transition={
                    introActive
                      ? { delay: titleDelay(1), duration: COVER_TIMELINE.title.duration, ease: COVER_EASE }
                      : doneTransition
                  }
                  className="inline-flex flex-nowrap items-center"
                >
                  <span className="text-[128px] leading-[1.3] font-extrabold tracking-[0.005em] text-[#1F7A7A]">
                    {parsedTitle.booster}
                  </span>

                  <svg
                    viewBox="0 0 34 56"
                    className="ml-[14px] h-[42px] w-[22px] shrink-0 translate-y-0.5"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M 17 50 L 17 8 M 6 19 L 17 7 L 28 19"
                      stroke="#1F7A7A"
                      strokeWidth="5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </motion.span>

                {/* Vòng tròn "hay" ~104px, nền kem đặc #FFF6E2 opacity 1, viền #B8862F 3px, chữ #2B1B12 54px */}
                <motion.span
                  initial={
                    introActive
                      ? { opacity: 0, y: COVER_TIMELINE.title.fromY, clipPath: TITLE_CLIP_HIDDEN }
                      : false
                  }
                  animate={
                    shouldPlayIntro
                      ? { opacity: 1, y: 0, clipPath: TITLE_CLIP_VISIBLE }
                      : { opacity: 1, y: 0 }
                  }
                  transition={
                    introActive
                      ? { delay: titleDelay(2), duration: COVER_TIMELINE.title.duration, ease: COVER_EASE }
                      : doneTransition
                  }
                  className="relative z-30 ml-[26px] inline-flex shrink-0 items-center opacity-100"
                >
                  <span className="h-[3px] w-3 rounded-full bg-[#B8862F]" aria-hidden="true" />
                  <span className="flex h-[104px] w-[104px] items-center justify-center rounded-full border-[3px] border-[#B8862F] bg-[#FFF6E2] text-[54px] leading-none font-bold italic text-[#2B1B12] opacity-100 shadow-[0_8px_18px_rgba(91,26,18,0.14)]">
                    {parsedTitle.hay}
                  </span>
                  <span className="h-[3px] w-3 rounded-full bg-[#B8862F]" aria-hidden="true" />
                </motion.span>
              </span>

              {/* c) “Lực cản” 128px, line-height 1.3, khoảng cách giữa hai dòng +24px */}
              <motion.span
                initial={
                  introActive
                    ? { opacity: 0, y: COVER_TIMELINE.title.fromY, clipPath: TITLE_CLIP_HIDDEN }
                    : false
                }
                animate={
                  shouldPlayIntro
                    ? { opacity: 1, y: 0, clipPath: TITLE_CLIP_VISIBLE }
                    : { opacity: 1, y: 0 }
                }
                transition={
                  introActive
                    ? { delay: titleDelay(3), duration: COVER_TIMELINE.title.duration, ease: COVER_EASE }
                    : doneTransition
                }
                style={{
                  textShadow: '0 6px 0 rgba(179,38,30,0.12)'
                }}
                className="mt-[-12px] block text-[128px] leading-[1.3] font-extrabold tracking-[0.005em] text-[#B3261E]"
              >
                {parsedTitle.barrier}
              </motion.span>

              {/* d) "đối với hành trình gìn giữ bản sắc văn hóa dân tộc của người trẻ?" 52px, line-height 1.65, max-w 760px */}
              {parsedTitle.suffix && (
                <motion.span
                  initial={
                    introActive
                      ? { opacity: 0, y: COVER_TIMELINE.title.fromY, clipPath: TITLE_CLIP_HIDDEN }
                      : false
                  }
                  animate={
                    shouldPlayIntro
                      ? { opacity: 1, y: 0, clipPath: TITLE_CLIP_VISIBLE }
                      : { opacity: 1, y: 0 }
                  }
                  transition={
                    introActive
                      ? { delay: titleDelay(4), duration: COVER_TIMELINE.title.duration, ease: COVER_EASE }
                      : doneTransition
                  }
                  className="mt-[10px] block max-w-[760px] text-[52px] leading-[1.65] font-bold tracking-[0.015em] text-[#2B1B12]"
                >
                  {parsedTitle.suffix}
                </motion.span>
              )}
            </span>
          ) : (
            <motion.span
              initial={
                introActive
                  ? { opacity: 0, y: COVER_TIMELINE.title.fromY, clipPath: TITLE_CLIP_HIDDEN }
                  : false
              }
              animate={
                shouldPlayIntro
                  ? { opacity: 1, y: 0, clipPath: TITLE_CLIP_VISIBLE }
                  : { opacity: 1, y: 0 }
              }
              transition={
                introActive
                  ? { delay: titleDelay(0), duration: COVER_TIMELINE.title.duration, ease: COVER_EASE }
                  : doneTransition
              }
              className="block max-w-[760px] text-[52px] leading-[1.65] font-extrabold tracking-[0.015em] text-[#2B1B12]"
            >
              {renderEditable(
                'title',
                def.title,
                titleMaxLen,
                (p, f) => commitField('title', p, f),
                { ariaLabel: 'Tiêu đề chính Slide 1' }
              )}
            </motion.span>
          )}
        </motion.h1>
      </div>

      {/* LỚP 11: DẢI NHÓM Ở ĐÁY TRÁI (x 104, y 952, cao 68px, chữ 34px, padding hai bên 56px, cách dòng cuối ≥ 90px, trên thanh P1–P5) */}
      <motion.div
        initial={
          introActive
            ? { opacity: 0, scaleX: COVER_TIMELINE.groupBar.fromScaleX }
            : false
        }
        animate={{ opacity: 1, scaleX: 1 }}
        transition={
          introActive
            ? { delay: COVER_TIMELINE.groupBar.delay, duration: COVER_TIMELINE.groupBar.duration, ease: COVER_EASE }
            : doneTransition
        }
        style={{
          left: 104,
          top: 952,
          height: 68,
          paddingLeft: 56,
          paddingRight: 56,
          transformOrigin: 'center center'
        }}
        className="absolute z-[11] inline-flex w-auto max-w-[880px] items-center justify-between gap-3.5 rounded-full border-2 border-[#C8963E] bg-[#FDF5E4]/95 shadow-[0_8px_22px_rgba(91,26,18,0.12)]"
      >
        <motion.div
          initial={introActive ? { opacity: 0 } : false}
          animate={{ opacity: 1 }}
          transition={
            introActive
              ? {
                  delay: COVER_TIMELINE.groupBar.textDelay,
                  duration: COVER_TIMELINE.groupBar.textDuration,
                  ease: COVER_EASE
                }
              : doneTransition
          }
          className="flex min-w-0 flex-1 items-center justify-between gap-3.5"
        >
          <span
            className="font-display shrink-0 text-[36px] leading-none font-bold text-[#C8963E] select-none"
            aria-hidden="true"
          >
            ‹
          </span>

          <div className="min-w-0 flex-1 text-center text-[34px] leading-[1.15] font-bold tracking-[-0.015em] whitespace-nowrap text-[#2B1B12]">
            {renderEditable(
              'subtitle',
              def.subtitle ?? '',
              subtitleMaxLen,
              (p, f) => commitField('subtitle', p, f),
              { singleLine: true, ariaLabel: 'Phụ đề Slide 1' }
            )}
          </div>

          <span
            className="font-display shrink-0 text-[36px] leading-none font-bold text-[#C8963E] select-none"
            aria-hidden="true"
          >
            ›
          </span>
        </motion.div>
      </motion.div>
    </motion.div>
  );

  return useCustomOuterImageLayout ? wrapWithImageLayout(coverBody) : coverBody;
};

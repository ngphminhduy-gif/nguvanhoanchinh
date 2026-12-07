import React, { useEffect, useState } from 'react';
import { useReducedMotion } from 'framer-motion';

export type DigitalAccentVariant =
  | 'circuit'
  | 'tri-connect'
  | 'pixels'
  | 'smartphone'
  | 'laptop'
  | 'elearning'
  | 'wifi'
  | 'play'
  | 'search'
  | 'share'
  | 'post-card'
  | 'video-post'
  | 'comment-bubble'
  | 'fact-alert'
  | 'label'
  | 'data-bars';

export type DigitalAccentTone = 'gold' | 'crimson' | 'jade' | 'brown';

export interface DigitalAccentProps {
  variant: DigitalAccentVariant;
  tone?: DigitalAccentTone;
  dark?: boolean;
  /** Position classes (e.g. "absolute top-8 right-20") or layout helpers */
  className?: string;
  style?: React.CSSProperties;
  /** Width in px on 1920x1080 stage; non-circuit variants are clamped to <= 150px (< 8% of 1920px) */
  widthPx?: number;
  /** Height in px (optional, defaults cleanly per variant) */
  heightPx?: number;
  /** Opacity override: clamped to 0.25-0.45 (light) or 0.30-0.50 (dark) */
  opacity?: number;
  /** Label text when variant === 'label' (or optional badge inside elearning/fact-alert) */
  labelText?: string;
  /** Optional hashtags rendered below post-card / video-post */
  hashtags?: string[];
  /** Circuit geometry orientation */
  orientation?: 'horizontal' | 'vertical' | 'stepped';
  /** True only when the containing slide is active & animated */
  active?: boolean;
  /** Syncs fade-in visibility (400ms) with slide/card reveal */
  visible?: boolean;
  /** External reduced-motion override */
  reducedMotion?: boolean;
  /** Toggle continuous ambient motion for this element (keep total <= 6/slide) */
  animateMotion?: boolean;
  /** Stagger delay in seconds for continuous motion */
  delaySec?: number;
}

const PALETTE: Record<DigitalAccentTone, string> = {
  gold: '#C8963E',
  crimson: '#B3261E',
  jade: '#2F6F6B',
  brown: '#5A3A22'
};

// Shared singleton FPS monitor (single rAF loop only when an active animated accent is visible)
let activeSubscriberCount = 0;
let lowFpsStatic = false;
let rafId = 0;
const fpsListeners = new Set<(isLow: boolean) => void>();

function notifyFpsListeners() {
  for (const listener of fpsListeners) {
    listener(lowFpsStatic);
  }
}

function startSharedFpsMonitor() {
  if (typeof window === 'undefined' || rafId || lowFpsStatic) return;
  let frameCount = 0;
  let windowStart = performance.now();
  let lastFrame = windowStart;
  let lowStreak = 0;

  const tick = (now: number) => {
    if (activeSubscriberCount <= 0 || lowFpsStatic) {
      rafId = 0;
      return;
    }
    const delta = now - lastFrame;
    lastFrame = now;
    // Ignore tab background switches / long pauses > 250ms
    if (delta > 0 && delta < 250) {
      frameCount += 1;
    } else if (delta >= 250) {
      frameCount = 0;
      windowStart = now;
    }

    const elapsed = now - windowStart;
    if (elapsed >= 1000 && frameCount >= 12) {
      const fps = (frameCount * 1000) / elapsed;
      if (fps < 45) {
        lowStreak += 1;
        if (lowStreak >= 2) {
          lowFpsStatic = true;
          rafId = 0;
          notifyFpsListeners();
          return;
        }
      } else {
        lowStreak = 0;
      }
      frameCount = 0;
      windowStart = now;
    }

    rafId = window.requestAnimationFrame(tick);
  };

  rafId = window.requestAnimationFrame(tick);
}

function stopSharedFpsMonitorIfIdle() {
  if (activeSubscriberCount <= 0 && rafId) {
    window.cancelAnimationFrame(rafId);
    rafId = 0;
  }
}

function useDigitalMotionEnabled(
  active: boolean,
  reducedMotionProp: boolean | undefined,
  animateMotion: boolean
): { canAnimate: boolean; isReduced: boolean } {
  const osReduced = useReducedMotion();
  const isReduced = Boolean(osReduced || reducedMotionProp);
  const [fpsHalted, setFpsHalted] = useState(lowFpsStatic);

  const shouldMonitor = Boolean(active && animateMotion && !isReduced && !fpsHalted);

  useEffect(() => {
    if (!shouldMonitor) return undefined;
    const listener = (isLow: boolean) => setFpsHalted(isLow);
    fpsListeners.add(listener);
    activeSubscriberCount += 1;
    startSharedFpsMonitor();

    return () => {
      fpsListeners.delete(listener);
      activeSubscriberCount = Math.max(0, activeSubscriberCount - 1);
      stopSharedFpsMonitorIfIdle();
    };
  }, [shouldMonitor]);

  return {
    canAnimate: Boolean(active && animateMotion && !isReduced && !fpsHalted),
    isReduced
  };
}

function clampOpacity(raw: number | undefined, dark: boolean): number {
  if (dark) {
    const val = raw ?? 0.4;
    return Math.max(0.3, Math.min(0.5, val));
  }
  const val = raw ?? 0.36;
  return Math.max(0.25, Math.min(0.45, val));
}

function getDefaultWidth(variant: DigitalAccentVariant): number {
  switch (variant) {
    case 'circuit':
      return 240;
    case 'tri-connect':
      return 250;
    case 'post-card':
    case 'video-post':
      return 140;
    case 'fact-alert':
      return 142;
    case 'comment-bubble':
      return 124;
    case 'elearning':
      return 126;
    case 'label':
      return 148;
    case 'laptop':
      return 84;
    case 'pixels':
      return 74;
    case 'data-bars':
      return 76;
    case 'smartphone':
      return 58;
    case 'wifi':
    case 'play':
    case 'search':
    case 'share':
    default:
      return 64;
  }
}

export const DigitalAccent: React.FC<DigitalAccentProps> = ({
  variant,
  tone = 'gold',
  dark = false,
  className = '',
  style,
  widthPx,
  heightPx,
  opacity,
  labelText = 'ONLINE',
  hashtags,
  orientation = 'horizontal',
  active = false,
  visible = true,
  reducedMotion,
  animateMotion = true,
  delaySec = 0
}) => {
  const { canAnimate, isReduced } = useDigitalMotionEnabled(active, reducedMotion, animateMotion);

  const isCircuitWide = variant === 'circuit' || variant === 'tri-connect';
  const rawWidth = widthPx ?? getDefaultWidth(variant);
  // Strict <= 8% of 1920px (153.6px) for all non-circuit accents
  const resolvedWidth = isCircuitWide ? rawWidth : Math.min(150, Math.max(32, rawWidth));

  // On dark backgrounds keep strictly bronze gold palette (#C8963E)
  const resolvedColor = dark ? PALETTE.gold : PALETTE[tone];
  const secondaryColor = dark ? PALETTE.gold : tone === 'crimson' ? PALETTE.brown : PALETTE.gold;
  const targetOpacity = clampOpacity(opacity, dark);

  const bobStyle: React.CSSProperties | undefined = canAnimate
    ? ({
        '--da-dur': '6s',
        '--da-delay': `${delaySec}s`
      } as React.CSSProperties)
    : undefined;

  const blinkStyle = (extraDelay = 0): React.CSSProperties | undefined =>
    canAnimate
      ? ({
          '--da-dur': '5s',
          '--da-delay': `${delaySec + extraDelay}s`
        } as React.CSSProperties)
      : undefined;

  const sweepStyle: React.CSSProperties | undefined = canAnimate
    ? ({
        '--da-dur': '7.5s',
        '--da-delay': `${delaySec}s`
      } as React.CSSProperties)
    : undefined;

  const pixelStyle: React.CSSProperties | undefined = canAnimate
    ? ({
        '--da-dur': '7.5s',
        '--da-delay': `${delaySec}s`
      } as React.CSSProperties)
    : undefined;

  const wrapperOpacity = visible ? targetOpacity : 0;
  const fadeTransition = isReduced
    ? 'opacity 150ms ease-out'
    : 'opacity 400ms cubic-bezier(0.22, 1, 0.36, 1)';

  const renderContent = () => {
    if (variant === 'circuit') {
      if (orientation === 'vertical') {
        const h = heightPx ?? 240;
        return (
          <div className="relative overflow-hidden" style={{ width: resolvedWidth, height: h }}>
            <svg viewBox="0 0 64 200" className="h-full w-full" fill="none">
              <path
                d="M 24 8 V 68 L 44 88 V 142 L 26 160 V 192"
                stroke={resolvedColor}
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <path
                d="M 44 26 V 54 M 16 116 H 44"
                stroke={secondaryColor}
                strokeWidth="1.5"
                strokeDasharray="4 4"
                strokeLinecap="round"
              />
              <circle cx="24" cy="10" r="3.5" fill={resolvedColor} />
              <circle
                cx="44"
                cy="88"
                r="4"
                stroke={resolvedColor}
                strokeWidth="1.75"
                fill="none"
                className={canAnimate ? 'animate-digital-blink' : undefined}
                style={blinkStyle(0.4)}
              />
              <circle cx="26" cy="190" r="3.5" fill={secondaryColor} />
            </svg>
            {canAnimate && (
              <div
                className="animate-digital-sweep-y pointer-events-none absolute inset-x-0 top-0 h-10"
                style={{
                  ...sweepStyle,
                  background: `linear-gradient(180deg, transparent 0%, ${resolvedColor} 50%, transparent 100%)`,
                  opacity: 0.55
                }}
              />
            )}
          </div>
        );
      }

      const h = heightPx ?? 64;
      const dPath =
        orientation === 'stepped'
          ? 'M 8 46 H 66 L 92 20 H 168 L 194 42 H 252'
          : 'M 8 32 H 76 L 96 16 H 164 L 184 32 H 252';
      return (
        <div className="relative overflow-hidden" style={{ width: resolvedWidth, height: h }}>
          <svg viewBox="0 0 260 64" className="h-full w-full" fill="none">
            <path
              d={dPath}
              stroke={resolvedColor}
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M 40 32 V 50 H 116 M 148 16 V 8 H 214"
              stroke={secondaryColor}
              strokeWidth="1.5"
              strokeDasharray="4 5"
              strokeLinecap="round"
            />
            <circle cx="10" cy={orientation === 'stepped' ? 46 : 32} r="3.5" fill={resolvedColor} />
            <circle
              cx="94"
              cy={orientation === 'stepped' ? 20 : 16}
              r="4.5"
              stroke={resolvedColor}
              strokeWidth="1.75"
              fill="none"
              className={canAnimate ? 'animate-digital-blink' : undefined}
              style={blinkStyle(0.2)}
            />
            <circle cx="164" cy={orientation === 'stepped' ? 20 : 16} r="3" fill={secondaryColor} />
            <circle
              cx="250"
              cy={orientation === 'stepped' ? 42 : 32}
              r="3.5"
              fill={resolvedColor}
            />
          </svg>
          {canAnimate && (
            <div
              className="animate-digital-sweep pointer-events-none absolute inset-y-0 left-0 w-16"
              style={{
                ...sweepStyle,
                background: `linear-gradient(90deg, transparent 0%, ${resolvedColor} 50%, transparent 100%)`,
                opacity: 0.6
              }}
            />
          )}
        </div>
      );
    }

    if (variant === 'tri-connect') {
      const h = heightPx ?? 102;
      return (
        <div className="relative overflow-hidden" style={{ width: resolvedWidth, height: h }}>
          <svg viewBox="0 0 260 106" className="h-full w-full" fill="none">
            <path
              d="M 36 74 Q 130 16 224 72"
              stroke="#C8963E"
              strokeWidth="1.75"
              strokeDasharray="6 5"
              strokeLinecap="round"
            />
            <path
              d="M 36 74 L 130 32 L 224 72"
              stroke="#2F6F6B"
              strokeWidth="1.75"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {/* Node 1: Gia đình */}
            <circle cx="36" cy="74" r="13" fill="#FBF8F1" stroke="#C8963E" strokeWidth="1.75" />
            <circle
              cx="36"
              cy="74"
              r="4.5"
              fill="#C8963E"
              className={canAnimate ? 'animate-digital-blink' : undefined}
              style={blinkStyle(0)}
            />
            {/* Node 2: Nhà trường */}
            <circle cx="130" cy="32" r="15" fill="#FBF8F1" stroke="#2F6F6B" strokeWidth="1.75" />
            <circle
              cx="130"
              cy="32"
              r="5"
              fill="#2F6F6B"
              className={canAnimate ? 'animate-digital-blink' : undefined}
              style={blinkStyle(0.8)}
            />
            {/* Node 3: Bản thân */}
            <circle cx="224" cy="72" r="13" fill="#FBF8F1" stroke="#B3261E" strokeWidth="1.75" />
            <circle
              cx="224"
              cy="72"
              r="4.5"
              fill="#B3261E"
              className={canAnimate ? 'animate-digital-blink' : undefined}
              style={blinkStyle(1.6)}
            />
          </svg>
          {canAnimate && (
            <div
              className="animate-digital-sweep pointer-events-none absolute inset-y-0 left-0 w-16"
              style={{
                ...sweepStyle,
                background:
                  'linear-gradient(90deg, transparent 0%, rgba(200,150,62,0.55) 50%, transparent 100%)'
              }}
            />
          )}
        </div>
      );
    }

    if (variant === 'pixels') {
      return (
        <svg
          viewBox="0 0 76 76"
          style={{ width: resolvedWidth, height: resolvedWidth, ...pixelStyle }}
          fill="none"
          className={canAnimate ? 'animate-digital-pixel' : undefined}
        >
          <rect x="8" y="14" width="10" height="10" rx="2" fill={resolvedColor} />
          <rect x="24" y="8" width="8" height="8" rx="2" stroke={resolvedColor} strokeWidth="1.75" />
          <rect x="44" y="20" width="12" height="12" rx="2.5" fill={secondaryColor} />
          <rect x="18" y="38" width="9" height="9" rx="2" stroke={secondaryColor} strokeWidth="1.75" />
          <rect
            x="38"
            y="46"
            width="8"
            height="8"
            rx="2"
            fill={resolvedColor}
            className={canAnimate ? 'animate-digital-blink' : undefined}
            style={blinkStyle(1.0)}
          />
          <rect x="56" y="44" width="6" height="6" rx="1.5" fill={resolvedColor} />
          <rect x="26" y="58" width="7" height="7" rx="1.5" stroke={resolvedColor} strokeWidth="1.5" />
        </svg>
      );
    }

    if (variant === 'smartphone') {
      const h = Math.round(resolvedWidth * 1.48);
      return (
        <svg
          viewBox="0 0 56 84"
          style={{ width: resolvedWidth, height: h, ...bobStyle }}
          fill="none"
          className={canAnimate ? 'animate-digital-bob' : undefined}
        >
          <rect
            x="8"
            y="6"
            width="40"
            height="72"
            rx="8"
            stroke={resolvedColor}
            strokeWidth="1.75"
          />
          <line x1="22" y1="13" x2="34" y2="13" stroke={resolvedColor} strokeWidth="1.75" strokeLinecap="round" />
          <rect x="14" y="21" width="28" height="20" rx="3" stroke={secondaryColor} strokeWidth="1.5" />
          <polygon points="25,27 25,35 33,31" fill={resolvedColor} />
          <line x1="15" y1="49" x2="41" y2="49" stroke={resolvedColor} strokeWidth="1.75" strokeLinecap="round" />
          <line x1="15" y1="56" x2="33" y2="56" stroke={secondaryColor} strokeWidth="1.5" strokeLinecap="round" />
          <circle
            cx="28"
            cy="69"
            r="2.5"
            fill={resolvedColor}
            className={canAnimate ? 'animate-digital-blink' : undefined}
            style={blinkStyle(0.5)}
          />
        </svg>
      );
    }

    if (variant === 'laptop' || variant === 'elearning') {
      const h = Math.round(resolvedWidth * 0.68);
      return (
        <div
          className={`flex flex-col items-center gap-1.5 ${canAnimate ? 'animate-digital-bob' : ''}`}
          style={{ width: resolvedWidth, ...bobStyle }}
        >
          <svg viewBox="0 0 96 58" style={{ width: Math.min(88, resolvedWidth), height: Math.min(54, h) }} fill="none">
            <rect x="14" y="6" width="68" height="40" rx="5" stroke={resolvedColor} strokeWidth="1.75" />
            <path d="M 6 49 H 90 L 84 54 H 12 Z" stroke={resolvedColor} strokeWidth="1.75" strokeLinejoin="round" />
            {variant === 'elearning' ? (
              <>
                <polygon points="44,19 44,33 56,26" stroke={secondaryColor} strokeWidth="1.75" strokeLinejoin="round" />
                <circle
                  cx="72"
                  cy="14"
                  r="2.5"
                  fill={resolvedColor}
                  className={canAnimate ? 'animate-digital-blink' : undefined}
                  style={blinkStyle(0.8)}
                />
              </>
            ) : (
              <>
                <line x1="24" y1="19" x2="54" y2="19" stroke={secondaryColor} strokeWidth="1.75" strokeLinecap="round" />
                <line x1="24" y1="27" x2="70" y2="27" stroke={resolvedColor} strokeWidth="1.5" strokeLinecap="round" />
                <line x1="24" y1="34" x2="46" y2="34" stroke={secondaryColor} strokeWidth="1.5" strokeLinecap="round" />
              </>
            )}
          </svg>
          {variant === 'elearning' && (
            <span
              className="rounded border px-2 py-0.5 text-[10px] leading-none font-bold tracking-[0.1em] uppercase"
              style={{ borderColor: resolvedColor, color: resolvedColor }}
            >
              {labelText || 'ONLINE'}
            </span>
          )}
        </div>
      );
    }

    if (variant === 'wifi') {
      return (
        <svg
          viewBox="0 0 64 56"
          style={{ width: resolvedWidth, height: Math.round(resolvedWidth * 0.85), ...bobStyle }}
          fill="none"
          className={canAnimate ? 'animate-digital-bob' : undefined}
        >
          <path
            d="M 10 22 Q 32 4 54 22"
            stroke={resolvedColor}
            strokeWidth="1.75"
            strokeLinecap="round"
          />
          <path
            d="M 18 31 Q 32 18 46 31"
            stroke={resolvedColor}
            strokeWidth="1.75"
            strokeLinecap="round"
          />
          <path
            d="M 25 40 Q 32 33 39 40"
            stroke={secondaryColor}
            strokeWidth="1.75"
            strokeLinecap="round"
          />
          <circle
            cx="32"
            cy="47"
            r="3.2"
            fill={resolvedColor}
            className={canAnimate ? 'animate-digital-blink' : undefined}
            style={blinkStyle(0.3)}
          />
        </svg>
      );
    }

    if (variant === 'play') {
      return (
        <svg
          viewBox="0 0 68 52"
          style={{ width: resolvedWidth, height: Math.round(resolvedWidth * 0.76), ...bobStyle }}
          fill="none"
          className={canAnimate ? 'animate-digital-bob' : undefined}
        >
          <rect x="6" y="6" width="56" height="40" rx="8" stroke={resolvedColor} strokeWidth="1.75" />
          <polygon
            points="28,17 28,35 44,26"
            stroke={resolvedColor}
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
        </svg>
      );
    }

    if (variant === 'search') {
      return (
        <svg
          viewBox="0 0 64 64"
          style={{ width: resolvedWidth, height: resolvedWidth, ...bobStyle }}
          fill="none"
          className={canAnimate ? 'animate-digital-bob' : undefined}
        >
          <circle cx="28" cy="28" r="16" stroke={resolvedColor} strokeWidth="1.75" />
          <line x1="40" y1="40" x2="54" y2="54" stroke={resolvedColor} strokeWidth="2" strokeLinecap="round" />
          <path
            d="M 21 28 L 26 33 L 35 23"
            stroke={secondaryColor}
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    }

    if (variant === 'share') {
      return (
        <svg
          viewBox="0 0 64 64"
          style={{ width: resolvedWidth, height: resolvedWidth, ...bobStyle }}
          fill="none"
          className={canAnimate ? 'animate-digital-bob' : undefined}
        >
          <circle cx="46" cy="16" r="6" stroke={resolvedColor} strokeWidth="1.75" />
          <circle cx="16" cy="32" r="6" stroke={resolvedColor} strokeWidth="1.75" />
          <circle cx="46" cy="48" r="6" stroke={secondaryColor} strokeWidth="1.75" />
          <line x1="21.5" y1="29" x2="40.5" y2="19" stroke={resolvedColor} strokeWidth="1.75" strokeLinecap="round" />
          <line x1="21.5" y1="35" x2="40.5" y2="45" stroke={secondaryColor} strokeWidth="1.75" strokeLinecap="round" />
        </svg>
      );
    }

    if (variant === 'data-bars') {
      return (
        <svg
          viewBox="0 0 76 54"
          style={{ width: resolvedWidth, height: Math.round(resolvedWidth * 0.71), ...bobStyle }}
          fill="none"
          className={canAnimate ? 'animate-digital-bob' : undefined}
        >
          <line x1="8" y1="46" x2="68" y2="46" stroke={resolvedColor} strokeWidth="1.75" strokeLinecap="round" />
          <rect x="13" y="30" width="8" height="16" rx="2" stroke={resolvedColor} strokeWidth="1.75" />
          <rect x="27" y="21" width="8" height="25" rx="2" stroke={secondaryColor} strokeWidth="1.75" />
          <rect x="41" y="13" width="8" height="33" rx="2" stroke={resolvedColor} strokeWidth="1.75" />
          <rect x="55" y="24" width="8" height="22" rx="2" stroke={secondaryColor} strokeWidth="1.75" />
          <path
            d="M 17 24 L 31 15 L 45 7 L 59 17"
            stroke={resolvedColor}
            strokeWidth="1.5"
            strokeDasharray="3 3"
            strokeLinecap="round"
          />
          <circle
            cx="45"
            cy="7"
            r="2.8"
            fill={resolvedColor}
            className={canAnimate ? 'animate-digital-blink' : undefined}
            style={blinkStyle(0.5)}
          />
        </svg>
      );
    }

    if (variant === 'post-card' || variant === 'video-post') {
      const isVideo = variant === 'video-post';
      return (
        <div
          className={`rounded-xl border px-2.5 py-2 ${canAnimate ? 'animate-digital-bob' : ''}`}
          style={{
            width: resolvedWidth,
            borderColor: resolvedColor,
            ...bobStyle
          }}
        >
          {/* Mini header: avatar + 2 faint bars */}
          <div className="flex items-center gap-2">
            <span
              className="h-5 w-5 shrink-0 rounded-full border"
              style={{ borderColor: resolvedColor }}
            />
            <div className="min-w-0 flex-1 space-y-1">
              <div className="h-[3px] w-4/5 rounded-full" style={{ backgroundColor: resolvedColor }} />
              <div className="h-[2.5px] w-3/5 rounded-full" style={{ backgroundColor: secondaryColor }} />
            </div>
          </div>

          {isVideo && (
            <div
              className="mt-1.5 flex h-8 items-center justify-center rounded-lg border"
              style={{ borderColor: secondaryColor }}
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none">
                <polygon
                  points="8,6 8,18 18,12"
                  stroke={resolvedColor}
                  strokeWidth="1.75"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
          )}

          {/* Heart - Comment - Share */}
          <div
            className="mt-2 flex items-center justify-between border-t pt-1.5"
            style={{ borderColor: `${resolvedColor}55` }}
          >
            {/* Heart */}
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none">
              <path
                d="M12 20s-7-4.5-7-9.5A4 4 0 0 1 12 7.5a4 4 0 0 1 7 3c0 5-7 9.5-7 9.5Z"
                stroke={PALETTE.crimson}
                strokeWidth="1.75"
                strokeLinejoin="round"
              />
            </svg>
            {/* Comment */}
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none">
              <path
                d="M5 6h14a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H9l-4 3v-3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z"
                stroke={resolvedColor}
                strokeWidth="1.75"
                strokeLinejoin="round"
              />
            </svg>
            {/* Share */}
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none">
              <path
                d="M14 5l6 6-6 6M20 11H9a5 5 0 0 0-5 5v2"
                stroke={secondaryColor}
                strokeWidth="1.75"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>

          {hashtags && hashtags.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-1">
              {hashtags.map((tag) => (
                <span
                  key={tag}
                  className="text-[9px] leading-tight font-bold"
                  style={{ color: resolvedColor }}
                >
                  {tag}
                </span>
              ))}
            </div>
          )}
        </div>
      );
    }

    if (variant === 'comment-bubble') {
      return (
        <div
          className={`relative rounded-xl border px-2.5 py-2 ${canAnimate ? 'animate-digital-bob' : ''}`}
          style={{
            width: resolvedWidth,
            borderColor: resolvedColor,
            ...bobStyle
          }}
        >
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex-1 space-y-1.5">
              <div className="h-[3px] w-full rounded-full" style={{ backgroundColor: resolvedColor }} />
              <div className="h-[3px] w-2/3 rounded-full" style={{ backgroundColor: secondaryColor }} />
            </div>
            <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0" fill="none">
              <circle cx="10" cy="10" r="7.5" stroke={resolvedColor} strokeWidth="1.75" />
              <line x1="10" y1="6.5" x2="10" y2="10.5" stroke={resolvedColor} strokeWidth="1.75" strokeLinecap="round" />
              <circle cx="10" cy="13.5" r="1" fill={resolvedColor} />
            </svg>
          </div>
        </div>
      );
    }

    if (variant === 'fact-alert') {
      return (
        <div
          className={`rounded-xl border px-2.5 py-2 ${canAnimate ? 'animate-digital-bob' : ''}`}
          style={{
            width: resolvedWidth,
            borderColor: resolvedColor,
            ...bobStyle
          }}
        >
          <div className="flex items-center gap-1.5">
            <svg viewBox="0 0 20 20" className="h-4 w-4 shrink-0" fill="none">
              <path
                d="M10 3L18 17H2L10 3Z"
                stroke={resolvedColor}
                strokeWidth="1.75"
                strokeLinejoin="round"
              />
              <line x1="10" y1="8.5" x2="10" y2="12" stroke={resolvedColor} strokeWidth="1.75" strokeLinecap="round" />
              <circle cx="10" cy="14.5" r="0.9" fill={resolvedColor} />
            </svg>
            <span
              className="truncate text-[10px] leading-none font-extrabold tracking-[0.06em] uppercase"
              style={{ color: resolvedColor }}
            >
              {labelText || 'TIN SAI LỆCH'}
            </span>
          </div>
          <div className="mt-1.5 space-y-1">
            <div className="h-[2.5px] w-full rounded-full" style={{ backgroundColor: resolvedColor }} />
            <div className="h-[2.5px] w-4/5 rounded-full" style={{ backgroundColor: secondaryColor }} />
          </div>
        </div>
      );
    }

    // Default: 'label' (thin-bordered small label <= 150px wide)
    return (
      <div
        className="inline-flex items-center justify-center rounded-md border px-2.5 py-1 text-center"
        style={{
          maxWidth: resolvedWidth,
          borderColor: resolvedColor,
          color: resolvedColor
        }}
      >
        <span className="text-[10px] leading-[1.15] font-extrabold tracking-[0.05em]">
          {labelText}
        </span>
      </div>
    );
  };

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none select-none ${
        !isReduced && visible ? 'animate-digital-fade' : ''
      } ${className}`}
      style={{
        opacity: wrapperOpacity,
        transition: fadeTransition,
        ...style
      }}
    >
      {renderContent()}
    </div>
  );
};

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Crosshair,
  HelpCircle,
  KeyRound,
  Moon,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
  Timer,
  Volume2,
  VolumeX,
  X
} from 'lucide-react';
import { SlideCanvas } from './SlideCanvas';
import {
  CLOSING_SEQUENCE_TOTAL_MS,
  type ClosingSlideLiveStatus
} from './ClosingThankYouSlide';
import { COVER_TIMELINE, type CoverSlideLiveStatus } from './CoverSlideS1';
import { PROJECTOR_PRESENCE_CHANNEL, PROJECTOR_PRESENCE_KEY } from './ProjectorView';
import { ToolsDrawer } from './ToolsDrawer';
import { ExportPptxButton } from './ExportPptxButton';
import { VideoModal } from './VideoModal';
import { SLIDES, getSlidePairTransition } from '../content/slides';
import { DEFAULT_LIVE_STATE, surveyStore, type SyncBackendMode } from '../services/surveyStore';
import {
  calculateStageScale,
  classifySwipeGesture,
  formatSecondsClock,
  isProjectorAlive,
  shouldAcceptRapidAction
} from '../utils/presentationHelpers';
import { formatVideoClock, parseVideoSource } from '../utils/videoHelpers';
import { preloadPresentationFonts, preloadSlideImages } from '../utils/preloadAssets';
import {
  EMPTY_OVERRIDES,
  hasSlideOverrides,
  resolveSlidesWithOverrides
} from '../utils/slideOverrides';
import {
  advanceSlideOrStep,
  filterVisibleResponses,
  getAutoSurveyTransition,
  getInitialStepForSlide,
  getNextActionPreview,
  getVisibleSlides,
  retreatSlideOrStep
} from '../utils/surveyLogic';
import type {
  ImageAssetRecord,
  LivePresentationState,
  PresentationOverrides,
  SharedAssetSlotId,
  SlideOverridePatch,
  SurveyResponseDoc
} from '../types/survey';

const PIN_STORAGE_KEY = 'nv12_console_pin_v2';
const PIN_UNLOCKED_KEY = 'nv12_console_unlocked_v2';
const NOTES_FONT_KEY = 'nv12_notes_font_size_v1';
const SMOOTH_MODE_STORAGE_KEY = 'nv12_smooth_mode_v1';
const SMOOTH_MODE_CHANNEL = 'nv12_smooth_mode_v1';
const SMOOTH_MODE_EVENT = 'nv12-smooth-mode-change';
const DEFAULT_PIN = '1234';

function safeGetStorage(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeSetStorage(key: string, val: string): void {
  try {
    localStorage.setItem(key, val);
  } catch {
    // ignore
  }
}

function readInitialNotesFont(): number {
  const raw = safeGetStorage(NOTES_FONT_KEY);
  const parsed = raw ? Number(raw) : NaN;
  if (Number.isFinite(parsed) && parsed >= 18 && parsed <= 36) {
    return parsed;
  }
  return 24;
}

const MiniatureSlideFrame = React.memo<{
  live: LivePresentationState;
  overrides?: PresentationOverrides;
  responses: SurveyResponseDoc[];
  assets: Partial<Record<SharedAssetSlotId, ImageAssetRecord>>;
  laserMode?: boolean;
  viewerStaticPreview?: boolean;
  onFrameClick?: () => void;
  onLaserMove?: (x: number, y: number) => void;
  onLaserLeave?: () => void;
  onVideoMetaReady?: (durationSec: number) => void;
  onVideoTimeReport?: (currentSec: number) => void;
  onVideoEnded?: () => void;
}>(({
  live,
  overrides,
  responses,
  assets,
  laserMode = false,
  viewerStaticPreview = false,
  onFrameClick,
  onLaserMove,
  onLaserLeave,
  onVideoMetaReady,
  onVideoTimeReport,
  onVideoEnded
}) => {
  const outerRef = useRef<HTMLDivElement | null>(null);
  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);
  const [scale, setScale] = useState(0.2);

  useEffect(() => {
    const el = outerRef.current;
    if (!el) return;
    let timerId: number | null = null;
    const update = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      setScale(calculateStageScale(rect.width, rect.height, 0));
    };
    const scheduleUpdate = () => {
      if (timerId !== null) window.clearTimeout(timerId);
      timerId = window.setTimeout(() => {
        timerId = null;
        update();
      }, 150);
    };
    update();
    const obs = new ResizeObserver(scheduleUpdate);
    obs.observe(el);
    return () => {
      if (timerId !== null) window.clearTimeout(timerId);
      obs.disconnect();
    };
  }, []);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!laserMode || !onLaserMove || !stageBoxRef.current) return;
    const rect = stageBoxRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    onLaserMove(nx, ny);
  };

  const scaledW = Math.max(120, Math.round(1920 * scale));
  const scaledH = Math.max(68, Math.round(1080 * scale));

  return (
    <div
      ref={outerRef}
      className="relative flex h-full w-full items-center justify-center overflow-hidden"
    >
      <div
        ref={stageBoxRef}
        onPointerDown={(e) => {
          pointerDownPosRef.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerUp={(e) => {
          const down = pointerDownPosRef.current;
          pointerDownPosRef.current = null;
          if (!laserMode && onFrameClick && down) {
            const dist = Math.hypot(e.clientX - down.x, e.clientY - down.y);
            if (dist < 8) {
              onFrameClick();
            }
          }
        }}
        onPointerMove={handlePointerMove}
        onPointerLeave={() => {
          pointerDownPosRef.current = null;
          if (laserMode && onLaserLeave) onLaserLeave();
        }}
        style={{ width: scaledW, height: scaledH }}
        className={`relative shrink-0 overflow-hidden rounded-xl border bg-[#1F1A17] shadow-xs ${
          laserMode
            ? 'cursor-crosshair border-[#C8963E]/45 ring-2 ring-[#B3261E]'
            : onFrameClick
              ? 'cursor-pointer border-[#C8963E]/65 hover:ring-2 hover:ring-[#C8963E]/60'
              : 'border-[#C8963E]/45'
        }`}
      >
        <div
          className="pointer-events-none absolute top-1/2 left-1/2 origin-center"
          style={{
            width: 1920,
            height: 1080,
            transform: `translate(-50%, -50%) scale(${scale})`
          }}
        >
          {live.blackout ? (
            <div className="flex h-full w-full items-center justify-center bg-[#1F1A17] text-4xl font-bold text-[#C8963E]">
              MÀN HÌNH ĐEN
            </div>
          ) : (
            <SlideCanvas
              live={live}
              overrides={overrides}
              responses={responses}
              assets={assets}
              viewerRole="console"
              viewerStaticPreview={viewerStaticPreview}
              onVideoMetaReady={onVideoMetaReady}
              onVideoTimeReport={onVideoTimeReport}
              onVideoEnded={onVideoEnded}
            />
          )}
        </div>

        {live.laserActive && !live.blackout && (
          <div
            className="pointer-events-none absolute z-30 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#EF4444] ring-4 ring-[#EF4444]/35"
            style={{
              left: `${(live.laserX ?? 0.5) * 100}%`,
              top: `${(live.laserY ?? 0.5) * 100}%`
            }}
          />
        )}
      </div>
    </div>
  );
});

MiniatureSlideFrame.displayName = 'MiniatureSlideFrame';

export const ConsoleView: React.FC<{ autoRehearsal?: boolean }> = ({
  autoRehearsal = false
}) => {
  const [unlocked, setUnlocked] = useState<boolean>(() => {
    return safeGetStorage(PIN_UNLOCKED_KEY) === '1';
  });
  const [currentPin, setCurrentPin] = useState<string>(
    () => safeGetStorage(PIN_STORAGE_KEY) || DEFAULT_PIN
  );
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState<string | null>(null);

  const [backendMode, setBackendMode] = useState<SyncBackendMode>('connecting');
  const [warningMessage, setWarningMessage] = useState<string | null>(null);
  const [live, setLive] = useState<LivePresentationState>(DEFAULT_LIVE_STATE);
  const [optimisticLive, setOptimisticLive] = useState<LivePresentationState | null>(null);
  const [responses, setResponses] = useState<SurveyResponseDoc[]>([]);
  const [assets, setAssets] = useState<Partial<Record<SharedAssetSlotId, ImageAssetRecord>>>({});
  const [activeOverrides, setActiveOverrides] = useState<PresentationOverrides>(EMPTY_OVERRIDES);
  const [projectorAudioUnlocked, setProjectorAudioUnlocked] = useState<boolean>(false);
  const [projectorVideoAudioBlocked, setProjectorVideoAudioBlocked] = useState<boolean>(false);

  // Opening video console control local states (never streamed continuously to Firestore)
  const [videoDurationSec, setVideoDurationSec] = useState<number>(0);
  const [videoCurrentSec, setVideoCurrentSec] = useState<number>(0);
  const [videoEnded, setVideoEnded] = useState<boolean>(false);
  const [seekDraft, setSeekDraft] = useState<number | null>(null);
  const [volumeDraft, setVolumeDraft] = useState<number | null>(null);
  const [closingLiveStatus, setClosingLiveStatus] = useState<ClosingSlideLiveStatus>({
    role: 'console',
    cloudsRunning: false,
    birdRunning: false,
    fps: 0,
    ts: 0,
    cloudsLoaded: 0,
    cloudsTotal: 10,
    cloudsVisible: 0
  });
  const [coverLiveStatus, setCoverLiveStatus] = useState<CoverSlideLiveStatus>({
    role: 'console',
    running: false,
    phoneActive: false,
    iconsActive: 0,
    fps: 0,
    ts: 0
  });

  // Projector presence status
  const [projectorLastSeen, setProjectorLastSeen] = useState<number | null>(() => {
    const raw = safeGetStorage(PROJECTOR_PRESENCE_KEY);
    const num = raw ? Number(raw) : NaN;
    return Number.isFinite(num) ? num : null;
  });
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  // Simplified UI states (Tools drawer CLOSED by default)
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [consoleVideoModalOpen, setConsoleVideoModalOpen] = useState(false);
  const [notesFontSize, setNotesFontSize] = useState<number>(readInitialNotesFont);
  const [showTimer, setShowTimer] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [timerRunning, setTimerRunning] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [laserMode, setLaserMode] = useState(false);
  const [smoothMode, setSmoothMode] = useState<boolean>(
    () => safeGetStorage(SMOOTH_MODE_STORAGE_KEY) === '1'
  );
  const [isTabVisible, setIsTabVisible] = useState<boolean>(() =>
    typeof document === 'undefined' ? true : !document.hidden
  );
  const [sampledFps, setSampledFps] = useState<number>(0);
  const [showSmoothSuggestion, setShowSmoothSuggestion] = useState(false);
  const [suggestionDismissed, setSuggestionDismissed] = useState(false);
  const [hasStoreSnap, setHasStoreSnap] = useState(false);

  const displayLive = optimisticLive ?? live;
  const liveRef = useRef<LivePresentationState>(displayLive);
  liveRef.current = displayLive;

  const didBootstrapRef = useRef(false);
  const hasLiveDataRef = useRef(false);
  const lastNextTsRef = useRef(0);
  const lastLaserSendRef = useRef(0);
  const laserOffTimerRef = useRef<number | null>(null);
  const fontDebounceRef = useRef<number | null>(null);
  const liveFlushTimerRef = useRef<number | null>(null);
  const pendingLivePatchRef = useRef<Partial<LivePresentationState> | null>(null);
  const smoothChannelRef = useRef<BroadcastChannel | null>(null);
  const lowFpsSinceRef = useRef<number | null>(null);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const closingWritingDoneRef = useRef(false);
  const coverIntroDoneRef = useRef(false);
  const prevNonCoverSlideNumRef = useRef<number>(displayLive.slide);
  const enteredCoverAtRef = useRef<number>(0);
  const lastVideoEndSecRef = useRef<Record<number, number>>({});
  const [closingSequenceDone, setClosingSequenceDone] = useState(false);

  const resolvedSlides = useMemo(
    () => resolveSlidesWithOverrides(SLIDES, activeOverrides),
    [activeOverrides]
  );
  const presentSlides = useMemo(
    () => getVisibleSlides(resolvedSlides, 'present'),
    [resolvedSlides]
  );

  useEffect(() => {
    preloadPresentationFonts();
  }, []);

  useEffect(() => {
    preloadSlideImages(assets);
  }, [assets]);

  useEffect(() => {
    const unsub = surveyStore.subscribe((snap) => {
      hasLiveDataRef.current = snap.hasLiveData;
      setHasStoreSnap(true);
      setBackendMode(snap.mode);
      setWarningMessage(snap.warningMessage);
      setLive(snap.live);
      if (pendingLivePatchRef.current) {
        setOptimisticLive({
          ...snap.live,
          ...pendingLivePatchRef.current,
          updatedAtMs: Date.now()
        });
      } else {
        setOptimisticLive(null);
      }
      setResponses(snap.responses);
      setAssets(snap.assets);
      setActiveOverrides(snap.overrides);
      setProjectorAudioUnlocked(snap.projectorAudioUnlocked);
      setProjectorVideoAudioBlocked(snap.projectorVideoAudioBlocked);
    });
    return unsub;
  }, []);

  useEffect(() => {
    const onVis = () => {
      setIsTabVisible(!document.hidden);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  useEffect(() => {
    let ch: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        ch = new BroadcastChannel(SMOOTH_MODE_CHANNEL);
        ch.onmessage = (ev) => {
          setSmoothMode(Boolean(ev.data));
        };
        smoothChannelRef.current = ch;
      }
    } catch {
      smoothChannelRef.current = null;
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key === SMOOTH_MODE_STORAGE_KEY) {
        setSmoothMode(e.newValue === '1');
      }
    };
    const onCustom = (e: Event) => {
      const ce = e as CustomEvent<boolean>;
      if (typeof ce.detail === 'boolean') {
        setSmoothMode(ce.detail);
      }
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener(SMOOTH_MODE_EVENT, onCustom);
    return () => {
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(SMOOTH_MODE_EVENT, onCustom);
      ch?.close();
      smoothChannelRef.current = null;
    };
  }, []);

  const currentIdxRaw = presentSlides.findIndex((s) => s.number === displayLive.slide);
  const currentIdx = currentIdxRaw >= 0 ? currentIdxRaw : 0;
  const currentDef = presentSlides[currentIdx] ?? resolvedSlides[0];
  const isVideoSlide = currentDef.id === 'mo-dau' || currentDef.id === 'video-ket';
  const hasActiveVideo = Boolean(
    isVideoSlide &&
      (parseVideoSource(currentDef.videoUrl).kind !== 'none' || currentDef.hasLocalVideo)
  );

  useEffect(() => {
    if (!isVideoSlide) {
      setVideoCurrentSec(0);
      setVideoEnded(false);
      setSeekDraft(null);
    } else if (!displayLive.videoPlaying && seekDraft === null) {
      setVideoCurrentSec(displayLive.videoTimeSec ?? 0);
    }
  }, [isVideoSlide, displayLive.videoPlaying, displayLive.videoTimeSec, seekDraft]);

  // Track ~7.04s closing calligraphy + flourish + 2 closing lines sequence so first Next finishes immediately
  useEffect(() => {
    if (
      currentDef.id !== 'ket-thuc' ||
      displayLive.step > 0 ||
      (displayLive.highlight ?? 0) >= 1
    ) {
      const done = currentDef.id === 'ket-thuc';
      closingWritingDoneRef.current = done;
      setClosingSequenceDone(done);
      return;
    }
    closingWritingDoneRef.current = false;
    setClosingSequenceDone(false);
    const timerId = window.setTimeout(() => {
      closingWritingDoneRef.current = true;
      setClosingSequenceDone(true);
    }, CLOSING_SEQUENCE_TOTAL_MS + 60);
    return () => window.clearTimeout(timerId);
  }, [currentDef.id, displayLive.slide, displayLive.step, displayLive.highlight, displayLive.videoCommandSeq]);

  // Listen for live clouds / Chim Lac / FPS status exclusively on slide 'ket-thuc'
  useEffect(() => {
    if (currentDef.id !== 'ket-thuc') return;
    const acceptStatus = (detail: ClosingSlideLiveStatus | null | undefined) => {
      if (!detail) return;
      setClosingLiveStatus((prev) => {
        // Prefer projector telemetry if recently reported (<2.5s), otherwise accept console preview
        if (
          prev.role === 'projector' &&
          detail.role !== 'projector' &&
          Date.now() - prev.ts < 2500
        ) {
          return prev;
        }
        return detail;
      });
    };

    const onCustom = (e: Event) => {
      const ce = e as CustomEvent<ClosingSlideLiveStatus>;
      acceptStatus(ce.detail);
    };
    window.addEventListener('closing-slide-status', onCustom);

    let ch: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        ch = new BroadcastChannel('closing-slide-status');
        ch.onmessage = (ev) => acceptStatus(ev.data as ClosingSlideLiveStatus);
      }
    } catch {
      ch = null;
    }

    return () => {
      window.removeEventListener('closing-slide-status', onCustom);
      ch?.close();
    };
  }, [currentDef.id]);

  // Track ~3.25s cover reveal sequence on 'bia' so first ▶ completes immediately and second ▶ advances
  useEffect(() => {
    if (currentDef.id !== 'bia') {
      prevNonCoverSlideNumRef.current = currentDef.number;
      coverIntroDoneRef.current = false;
      return;
    }

    const cameBackFromLater = prevNonCoverSlideNumRef.current > currentDef.number;
    const prefersReduced =
      typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

    if (displayLive.step > 0 || cameBackFromLater) {
      coverIntroDoneRef.current = true;
      return;
    }

    coverIntroDoneRef.current = false;
    enteredCoverAtRef.current = Date.now();
    const waitMs = prefersReduced
      ? Math.round(COVER_TIMELINE.reducedFadeDuration * 1000) + 50
      : COVER_TIMELINE.totalIntroMs + 50;
    const timerId = window.setTimeout(() => {
      coverIntroDoneRef.current = true;
    }, waitMs);
    return () => window.clearTimeout(timerId);
  }, [currentDef.id, currentDef.number, displayLive.slide, displayLive.step]);

  // Listen for live cover phone / icon / FPS status exclusively on slide 'bia'
  useEffect(() => {
    if (currentDef.id !== 'bia') return;
    const acceptStatus = (detail: CoverSlideLiveStatus | null | undefined) => {
      if (!detail) return;
      if (
        detail.role === 'projector' &&
        detail.introDone === true &&
        detail.ts >= enteredCoverAtRef.current + 400
      ) {
        coverIntroDoneRef.current = true;
      }
      setCoverLiveStatus((prev) => {
        if (
          prev.role === 'projector' &&
          detail.role !== 'projector' &&
          Date.now() - prev.ts < 2500
        ) {
          return prev;
        }
        return detail;
      });
    };

    const onCustom = (e: Event) => {
      const ce = e as CustomEvent<CoverSlideLiveStatus>;
      acceptStatus(ce.detail);
    };
    window.addEventListener('cover-slide-status', onCustom);

    let ch: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        ch = new BroadcastChannel('cover-slide-status');
        ch.onmessage = (ev) => acceptStatus(ev.data as CoverSlideLiveStatus);
      }
    } catch {
      ch = null;
    }

    return () => {
      window.removeEventListener('cover-slide-status', onCustom);
      ch?.close();
    };
  }, [currentDef.id]);

  // Projector heartbeat listener (BroadcastChannel + localStorage + 2.5s tick)
  useEffect(() => {
    let channel: BroadcastChannel | null = null;
    try {
      if ('BroadcastChannel' in window) {
        channel = new BroadcastChannel(PROJECTOR_PRESENCE_CHANNEL);
        channel.onmessage = (event) => {
          const data = event.data as { type?: string; ts?: number } | null;
          if (data?.type === 'ping') {
            setProjectorLastSeen(data.ts ?? Date.now());
            setNowTick(Date.now());
          } else if (data?.type === 'bye') {
            setProjectorLastSeen(null);
          }
        };
      }
    } catch {
      // ignore
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key === PROJECTOR_PRESENCE_KEY) {
        const num = e.newValue ? Number(e.newValue) : NaN;
        setProjectorLastSeen(Number.isFinite(num) ? num : null);
        setNowTick(Date.now());
      }
    };
    window.addEventListener('storage', onStorage);

    const pollId = window.setInterval(() => {
      const raw = safeGetStorage(PROJECTOR_PRESENCE_KEY);
      const num = raw ? Number(raw) : NaN;
      setProjectorLastSeen(Number.isFinite(num) ? num : null);
      setNowTick(Date.now());
    }, 2500);

    return () => {
      window.removeEventListener('storage', onStorage);
      window.clearInterval(pollId);
      channel?.close();
    };
  }, []);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  useEffect(() => {
    return () => {
      if (laserOffTimerRef.current !== null) {
        window.clearTimeout(laserOffTimerRef.current);
      }
      if (fontDebounceRef.current !== null) {
        window.clearTimeout(fontDebounceRef.current);
      }
      if (liveFlushTimerRef.current !== null) {
        window.clearTimeout(liveFlushTimerRef.current);
        liveFlushTimerRef.current = null;
      }
      if (pendingLivePatchRef.current) {
        const pending = pendingLivePatchRef.current;
        pendingLivePatchRef.current = null;
        void surveyStore.updateLiveState(pending);
      }
    };
  }, []);

  // Ensure initial live/state document exists only when missing or auto-enabling rehearsal mode
  useEffect(() => {
    if (!unlocked || !hasStoreSnap || didBootstrapRef.current) return;
    didBootstrapRef.current = true;
    if (autoRehearsal && !liveRef.current.rehearsalMode) {
      void surveyStore.updateLiveState({ rehearsalMode: true });
    } else if (!hasLiveDataRef.current) {
      void surveyStore.updateLiveState({});
    }
  }, [unlocked, hasStoreSnap, autoRehearsal]);

  // Single lightweight FPS sampler for non-Cover/non-Closing slides when console is unlocked & visible
  useEffect(() => {
    const usesSlideOwnFps = currentDef.id === 'bia' || currentDef.id === 'ket-thuc';
    if (!unlocked || !isTabVisible || usesSlideOwnFps) {
      return;
    }
    let rafId = 0;
    let frames = 0;
    let windowStart = performance.now();
    const tick = (now: number) => {
      frames += 1;
      const elapsed = now - windowStart;
      if (elapsed >= 600) {
        const nextFps = Math.max(1, Math.min(120, Math.round((frames * 1000) / elapsed)));
        setSampledFps(nextFps);
        frames = 0;
        windowStart = now;
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [unlocked, isTabVisible, currentDef.id]);

  const activeFps =
    currentDef.id === 'bia' && coverLiveStatus.ts > 0 && coverLiveStatus.fps > 0
      ? coverLiveStatus.fps
      : currentDef.id === 'ket-thuc' && closingLiveStatus.ts > 0 && closingLiveStatus.fps > 0
        ? closingLiveStatus.fps
        : sampledFps;

  // Monitor FPS: suggest enabling Smooth Mode only after >= 5s continuously < 40fps (never auto-enable)
  useEffect(() => {
    if (!unlocked || !isTabVisible || smoothMode || suggestionDismissed) {
      lowFpsSinceRef.current = null;
      if (smoothMode) {
        setShowSmoothSuggestion(false);
      }
      return;
    }
    if (activeFps <= 0 || activeFps >= 40) {
      lowFpsSinceRef.current = null;
      if (activeFps >= 40) {
        setShowSmoothSuggestion(false);
      }
      return;
    }
    const now = Date.now();
    if (lowFpsSinceRef.current === null) {
      lowFpsSinceRef.current = now;
    }
    const elapsed = now - lowFpsSinceRef.current;
    if (elapsed >= 5000) {
      setShowSmoothSuggestion(true);
      return;
    }
    const remaining = 5000 - elapsed;
    const timerId = window.setTimeout(() => {
      setShowSmoothSuggestion(true);
    }, remaining);
    return () => window.clearTimeout(timerId);
  }, [unlocked, isTabVisible, smoothMode, suggestionDismissed, activeFps]);

  // Optional stopwatch timer (console-only)
  useEffect(() => {
    if (!showTimer || !timerRunning) return;
    const id = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [showTimer, timerRunning]);

  const openFullScreenEditor = useCallback(() => {
    setLaserMode(false);
    setDrawerOpen(false);
    window.location.hash = '#/dieu-hanh/sua';
  }, []);

  const handleSaveConsoleVideoPatch = useCallback(
    (patch: Partial<SlideOverridePatch>) => {
      const targetNum = currentDef.number;
      const existing = activeOverrides.slides?.[targetNum] ?? {};
      void surveyStore.saveOverrides({
        ...activeOverrides,
        slides: {
          ...activeOverrides.slides,
          [targetNum]: { ...existing, ...patch }
        },
        updatedAtMs: Date.now()
      });
    },
    [activeOverrides, currentDef.number]
  );

  const setSmoothModeGlobal = useCallback((next: boolean) => {
    setSmoothMode(next);
    safeSetStorage(SMOOTH_MODE_STORAGE_KEY, next ? '1' : '0');
    try {
      smoothChannelRef.current?.postMessage(next);
    } catch {
      // ignore
    }
    window.dispatchEvent(new CustomEvent(SMOOTH_MODE_EVENT, { detail: next }));
    if (next) {
      lowFpsSinceRef.current = null;
      setShowSmoothSuggestion(false);
    }
  }, []);

  const handleToggleSmoothMode = useCallback(() => {
    setSmoothModeGlobal(!smoothMode);
  }, [setSmoothModeGlobal, smoothMode]);

  const applyOptimisticPatch = useCallback((patch: Partial<LivePresentationState>) => {
    const current = liveRef.current;
    const filteredPatch: Partial<LivePresentationState> = {};
    let hasChange = false;
    (Object.keys(patch) as (keyof LivePresentationState)[]).forEach((key) => {
      const val = patch[key];
      if (val !== undefined && !Object.is(current[key], val)) {
        (filteredPatch as Record<string, unknown>)[key] = val;
        hasChange = true;
      }
    });
    if (!hasChange) return;

    const nextOptimistic: LivePresentationState = {
      ...current,
      ...filteredPatch,
      updatedAtMs: Date.now()
    };
    liveRef.current = nextOptimistic;
    setOptimisticLive(nextOptimistic);

    pendingLivePatchRef.current = {
      ...(pendingLivePatchRef.current ?? {}),
      ...filteredPatch
    };
    if (liveFlushTimerRef.current !== null) {
      window.clearTimeout(liveFlushTimerRef.current);
    }
    liveFlushTimerRef.current = window.setTimeout(() => {
      liveFlushTimerRef.current = null;
      const toFlush = pendingLivePatchRef.current;
      pendingLivePatchRef.current = null;
      if (toFlush && Object.keys(toFlush).length > 0) {
        void surveyStore.updateLiveState(toFlush);
      }
    }, 150);
  }, []);

  // Automatically close survey when 2:30 server countdown reaches 0 (preserving closesAtMs for +15s phone grace)
  useEffect(() => {
    if (!unlocked) return;
    if (displayLive.surveyStatus !== 'running' || typeof displayLive.closesAtMs !== 'number') {
      return;
    }
    const delayMs = Math.max(0, displayLive.closesAtMs - surveyStore.getServerNowMs());
    const id = window.setTimeout(() => {
      applyOptimisticPatch({
        round1Open: false,
        round2Open: false,
        surveyStatus: 'closed',
        pausedRemainingMs: null
      });
    }, delayMs + 50);
    return () => window.clearTimeout(id);
  }, [unlocked, displayLive.surveyStatus, displayLive.closesAtMs, applyOptimisticPatch]);

  const applySlideAndStep = useCallback(
    (nextSlide: number, nextStep: number) => {
      const current = liveRef.current;
      const slideChanged = nextSlide !== current.slide;
      const transitionPatch = getAutoSurveyTransition(
        current.slide,
        nextSlide,
        {
          round1Open: current.round1Open,
          round2Open: current.round2Open,
          surveyStatus: current.surveyStatus,
          closesAtMs: current.closesAtMs,
          pausedRemainingMs: current.pausedRemainingMs
        },
        surveyStore.getServerNowMs(),
        resolvedSlides
      );
      const prevDef = resolvedSlides.find((s) => s.number === current.slide);
      const nextDefTarget = resolvedSlides.find((s) => s.number === nextSlide);
      const returningToClosingVideo =
        slideChanged &&
        prevDef?.id === 'ket-thuc' &&
        nextDefTarget?.id === 'video-ket';
      const restoredEndSec = returningToClosingVideo
        ? (lastVideoEndSecRef.current[nextSlide] ??
          (nextDefTarget?.localVideoMeta?.durationSec
            ? Math.max(0, nextDefTarget.localVideoMeta.durationSec - 0.04)
            : 0))
        : 0;

      const stopVideoPatch: Partial<LivePresentationState> = slideChanged
        ? {
            videoPlaying: false,
            videoTimeSec: Number(Math.max(0, restoredEndSec).toFixed(2)),
            videoAnchorMs: 0,
            videoCommandSeq: (current.videoCommandSeq ?? 0) + 1
          }
        : {};
      if (slideChanged) {
        setVideoEnded(returningToClosingVideo && restoredEndSec > 0);
        setVideoCurrentSec(restoredEndSec);
        setSeekDraft(null);
      }
      applyOptimisticPatch({
        slide: nextSlide,
        step: nextStep,
        ...(slideChanged ? { highlight: 0 } : {}),
        ...stopVideoPatch,
        ...(transitionPatch ?? {})
      });
    },
    [applyOptimisticPatch, resolvedSlides]
  );

  // If current live slide becomes hidden, move cleanly to the first visible slide
  useEffect(() => {
    if (!unlocked || presentSlides.length === 0) return;
    if (!presentSlides.some((s) => s.number === displayLive.slide)) {
      const target = presentSlides[0];
      applySlideAndStep(target.number, getInitialStepForSlide(target.number, presentSlides));
    }
  }, [unlocked, presentSlides, displayLive.slide, applySlideAndStep]);

  // 150ms double-click guard on Sau ▶
  const handleNext = useCallback(() => {
    const now = Date.now();
    if (!shouldAcceptRapidAction(lastNextTsRef.current, now, 150)) {
      return;
    }
    lastNextTsRef.current = now;

    const activeDef = presentSlides.find((s) => s.number === liveRef.current.slide);
    if (
      activeDef?.id === 'bia' &&
      liveRef.current.step === 0 &&
      !coverIntroDoneRef.current
    ) {
      coverIntroDoneRef.current = true;
      applyOptimisticPatch({ step: 1 });
      return;
    }

    if (
      activeDef?.id === 'ket-thuc' &&
      liveRef.current.step === 0 &&
      (liveRef.current.highlight ?? 0) === 0 &&
      !closingWritingDoneRef.current
    ) {
      closingWritingDoneRef.current = true;
      setClosingSequenceDone(true);
      applyOptimisticPatch({ highlight: 1 });
      return;
    }

    const { slide, step } = advanceSlideOrStep(
      liveRef.current.slide,
      liveRef.current.step,
      presentSlides
    );
    applySlideAndStep(slide, step);
  }, [applyOptimisticPatch, applySlideAndStep, presentSlides]);

  const handlePrev = useCallback(() => {
    const { slide, step } = retreatSlideOrStep(
      liveRef.current.slide,
      liveRef.current.step,
      presentSlides
    );
    applySlideAndStep(slide, step);
  }, [applySlideAndStep, presentSlides]);

  const handleJumpSlide = useCallback(
    (targetSlide: number) => {
      const match =
        presentSlides.find((s) => s.number === targetSlide) ??
        presentSlides[Math.max(0, Math.min(presentSlides.length - 1, targetSlide - 1))] ??
        presentSlides[0];
      if (!match) return;
      applySlideAndStep(match.number, getInitialStepForSlide(match.number, presentSlides));
    },
    [applySlideAndStep, presentSlides]
  );

  const handleToggleBlackout = useCallback(() => {
    applyOptimisticPatch({ blackout: !liveRef.current.blackout });
  }, [applyOptimisticPatch]);

  const handleReplayClosingQuill = useCallback(() => {
    closingWritingDoneRef.current = false;
    setClosingSequenceDone(false);
    applyOptimisticPatch({
      step: 0,
      highlight: 0,
      videoCommandSeq: (liveRef.current.videoCommandSeq ?? 0) + 1
    });
  }, [applyOptimisticPatch]);

  const handleSetHighlight = useCallback(
    (index: number) => {
      const nextVal = index === 0 ? 0 : liveRef.current.highlight === index ? 0 : index;
      applyOptimisticPatch({ highlight: nextVal });
    },
    [applyOptimisticPatch]
  );

  const handleToggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // ignore if blocked in iframe
    }
  }, []);

  const handleToggleLaserMode = useCallback(() => {
    setLaserMode((prev) => {
      const next = !prev;
      if (!next) {
        if (laserOffTimerRef.current !== null) {
          window.clearTimeout(laserOffTimerRef.current);
          laserOffTimerRef.current = null;
        }
        applyOptimisticPatch({ laserActive: false });
      }
      return next;
    });
  }, [applyOptimisticPatch]);

  // Throttled <= 30 updates/sec (33ms) + auto-off 2s
  const handleLaserMove = useCallback((nx: number, ny: number) => {
    const now = Date.now();
    if (now - lastLaserSendRef.current < 33) return;
    lastLaserSendRef.current = now;
    void surveyStore.updateLiveState({
      laserActive: true,
      laserX: Number(nx.toFixed(4)),
      laserY: Number(ny.toFixed(4))
    });
    if (laserOffTimerRef.current !== null) {
      window.clearTimeout(laserOffTimerRef.current);
    }
    laserOffTimerRef.current = window.setTimeout(() => {
      void surveyStore.updateLiveState({ laserActive: false });
      laserOffTimerRef.current = null;
    }, 2000);
  }, []);

  const handleLaserLeave = useCallback(() => {
    if (laserOffTimerRef.current !== null) {
      window.clearTimeout(laserOffTimerRef.current);
      laserOffTimerRef.current = null;
    }
    if (liveRef.current.laserActive) {
      void surveyStore.updateLiveState({ laserActive: false });
    }
  }, []);

  const handleFontSizeChange = useCallback((nextSize: number) => {
    setNotesFontSize(nextSize);
    if (fontDebounceRef.current !== null) {
      window.clearTimeout(fontDebounceRef.current);
    }
    fontDebounceRef.current = window.setTimeout(() => {
      safeSetStorage(NOTES_FONT_KEY, String(nextSize));
      fontDebounceRef.current = null;
    }, 180);
  }, []);

  const handleVideoTogglePlay = useCallback(() => {
    const cur = liveRef.current;
    const isPlaying = Boolean(cur.videoPlaying);
    const nextSeq = (cur.videoCommandSeq ?? 0) + 1;
    if (isPlaying) {
      const pausedAt =
        videoCurrentSec > 0
          ? videoCurrentSec
          : cur.videoTimeSec ?? 0;
      applyOptimisticPatch({
        videoPlaying: false,
        videoTimeSec: Number(pausedAt.toFixed(2)),
        videoAnchorMs: 0,
        videoCommandSeq: nextSeq
      });
    } else {
      const atEnd =
        videoEnded ||
        (videoDurationSec > 0 && videoCurrentSec >= Math.max(0, videoDurationSec - 0.25));
      const startAt = atEnd ? 0 : Math.max(0, videoCurrentSec);
      setVideoEnded(false);
      if (atEnd) setVideoCurrentSec(0);
      applyOptimisticPatch({
        videoPlaying: true,
        videoTimeSec: Number(startAt.toFixed(2)),
        videoAnchorMs: surveyStore.getServerNowMs(),
        videoCommandSeq: nextSeq
      });
    }
  }, [applyOptimisticPatch, videoCurrentSec, videoDurationSec, videoEnded]);

  const handleVideoRestart = useCallback(() => {
    const cur = liveRef.current;
    setVideoEnded(false);
    setVideoCurrentSec(0);
    setSeekDraft(null);
    applyOptimisticPatch({
      videoPlaying: true,
      videoTimeSec: 0,
      videoAnchorMs: surveyStore.getServerNowMs(),
      videoCommandSeq: (cur.videoCommandSeq ?? 0) + 1
    });
  }, [applyOptimisticPatch]);

  const handleVideoToggleMute = useCallback(() => {
    const cur = liveRef.current;
    applyOptimisticPatch({ videoMuted: !cur.videoMuted });
  }, [applyOptimisticPatch]);

  const handleVideoSeekCommit = useCallback(
    (targetSec: number) => {
      const cur = liveRef.current;
      const safeSec = Math.max(0, Number(targetSec.toFixed(2)));
      setVideoEnded(false);
      setVideoCurrentSec(safeSec);
      setSeekDraft(null);
      applyOptimisticPatch({
        videoTimeSec: safeSec,
        videoAnchorMs: cur.videoPlaying ? surveyStore.getServerNowMs() : 0,
        videoCommandSeq: (cur.videoCommandSeq ?? 0) + 1
      });
    },
    [applyOptimisticPatch]
  );

  const handleVideoVolumeCommit = useCallback(
    (vol: number) => {
      const clamped = Math.max(0, Math.min(100, Math.round(vol)));
      setVolumeDraft(null);
      applyOptimisticPatch({
        videoVolume: clamped,
        ...(clamped > 0 && liveRef.current.videoMuted ? { videoMuted: false } : {})
      });
    },
    [applyOptimisticPatch]
  );

  const handleVideoEnded = useCallback(() => {
    const cur = liveRef.current;
    setVideoEnded(true);
    const endPos = videoDurationSec > 0 ? videoDurationSec : videoCurrentSec;
    if (endPos > 0) {
      lastVideoEndSecRef.current[cur.slide] = endPos;
      setVideoCurrentSec(endPos);
    }
    const activeDef = presentSlides.find((s) => s.number === cur.slide);
    if (activeDef?.id === 'video-ket' && activeDef.autoAdvanceOnEnd) {
      const next = advanceSlideOrStep(cur.slide, cur.step, presentSlides);
      if (next.slide !== cur.slide) {
        applySlideAndStep(next.slide, next.step);
        return;
      }
    }
    if (cur.videoPlaying) {
      applyOptimisticPatch({
        videoPlaying: false,
        videoTimeSec: Number(Math.max(0, endPos).toFixed(2)),
        videoAnchorMs: 0
      });
    }
  }, [applyOptimisticPatch, applySlideAndStep, presentSlides, videoCurrentSec, videoDurationSec]);

  // Keyboard shortcuts when unlocked
  useEffect(() => {
    if (!unlocked) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTextInput =
        target instanceof HTMLInputElement &&
        !['range', 'checkbox', 'radio', 'button', 'submit', 'reset'].includes(target.type);
      const isTyping = Boolean(
        target &&
          (isTextInput ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
      );

      if (isTyping) {
        if (e.key === 'Escape') {
          target?.blur();
        }
        return;
      }

      if (e.key === 'e' || e.key === 'E') {
        e.preventDefault();
        openFullScreenEditor();
        return;
      }

      if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        if (shortcutsOpen) {
          setShortcutsOpen(false);
          return;
        }
        if (drawerOpen) {
          setDrawerOpen(false);
          return;
        }
        handleSetHighlight(0);
        return;
      }

      if (isVideoSlide && hasActiveVideo && (e.key === 'p' || e.key === 'P')) {
        e.preventDefault();
        handleVideoTogglePlay();
        return;
      }

      if (isVideoSlide && hasActiveVideo && (e.key === 'm' || e.key === 'M')) {
        e.preventDefault();
        handleVideoToggleMute();
        return;
      }

      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
        e.preventDefault();
        handleNext();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        handlePrev();
      } else if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        handleToggleBlackout();
      } else if (e.key >= '1' && e.key <= '5') {
        e.preventDefault();
        handleSetHighlight(Number(e.key));
      } else if (e.key === '0') {
        e.preventDefault();
        handleSetHighlight(0);
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        void handleToggleFullscreen();
      } else if (e.key === 'g' || e.key === 'G') {
        e.preventDefault();
        setDrawerOpen((v) => !v);
      } else if (e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        handleToggleLaserMode();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    unlocked,
    shortcutsOpen,
    drawerOpen,
    isVideoSlide,
    hasActiveVideo,
    handleVideoTogglePlay,
    handleVideoToggleMute,
    handleNext,
    handlePrev,
    handleToggleBlackout,
    handleSetHighlight,
    handleToggleFullscreen,
    handleToggleLaserMode,
    openFullScreenEditor
  ]);

  const handlePinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const expectedPin = safeGetStorage(PIN_STORAGE_KEY) || DEFAULT_PIN;
    if (pinInput.trim() === expectedPin) {
      safeSetStorage(PIN_STORAGE_KEY, expectedPin);
      safeSetStorage(PIN_UNLOCKED_KEY, '1');
      setCurrentPin(expectedPin);
      setUnlocked(true);
      setPinError(null);
    } else {
      setPinError('Mã PIN chưa đúng. Thử lại (mặc định: 1234).');
    }
  };

  const nextDef = presentSlides[currentIdx + 1] ?? null;
  const nextPairTransition = nextDef
    ? getSlidePairTransition(currentDef.id, nextDef.id, presentSlides)
    : null;
  const showTransitionInspector =
    currentDef.id === 'thanh-vien' ||
    currentDef.id === 'video-ket' ||
    currentDef.id === 'ket-thuc';
  const nextSlideLive = useMemo<LivePresentationState | null>(() => {
    if (!nextDef) return null;
    return {
      ...displayLive,
      slide: nextDef.number,
      step: nextDef.stepsCount,
      highlight: 0,
      blackout: false,
      laserActive: false
    };
  }, [displayLive, nextDef]);

  if (!unlocked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F6EEDC] p-6 text-[#1F1A17]">
        <form
          onSubmit={handlePinSubmit}
          className="w-full max-w-md rounded-3xl border border-[#C8963E]/45 bg-[#FBF8F1] p-8 shadow-sm"
        >
          <div className="mb-4 flex items-center gap-3 text-[#B3261E]">
            <KeyRound className="h-7 w-7" />
            <h1 className="font-display text-2xl font-bold">Mở màn hình Điều hành</h1>
          </div>
          <p className="mb-5 text-sm leading-relaxed text-[#1F1A17]/75">
            Nhập mã PIN 4 số để tránh học sinh mở nhầm màn điều khiển (mặc định lần đầu:{' '}
            <strong>1234</strong>).
          </p>
          <label
            htmlFor="console-pin-input"
            className="block text-xs font-bold uppercase tracking-wider text-[#1F1A17]/70"
          >
            Mã PIN 4 số
          </label>
          <input
            id="console-pin-input"
            type="password"
            inputMode="numeric"
            maxLength={4}
            value={pinInput}
            onChange={(e) => {
              setPinInput(e.target.value.replace(/\D/g, '').slice(0, 4));
              setPinError(null);
            }}
            placeholder="••••"
            className="mt-2 w-full rounded-xl border border-[#1F1A17]/25 bg-white px-4 py-3 text-center text-2xl font-bold tracking-[0.5em] text-[#1F1A17] focus:border-[#2F6F6B] focus:outline-none"
            autoFocus
          />
          {pinError && <p className="mt-2 text-sm font-semibold text-[#B3261E]">{pinError}</p>}
          <div className="mt-6 flex items-center gap-3">
            <a
              href="#/"
              className="rounded-xl border border-[#1F1A17]/20 px-4 py-2.5 text-sm font-semibold text-[#1F1A17] hover:bg-[#EDE2C8]"
            >
              Quay lại
            </a>
            <button
              type="submit"
              className="flex-1 rounded-xl bg-[#B3261E] px-5 py-2.5 text-sm font-bold text-white hover:bg-[#961f18]"
            >
              Xác nhận mở
            </button>
          </div>
        </form>
      </div>
    );
  }

  const nextActionPreview = getNextActionPreview(
    currentDef.number,
    displayLive.step,
    presentSlides
  );
  const projectorConnected = isProjectorAlive(projectorLastSeen, nowTick, 7000);

  const surveyRealCount = filterVisibleResponses(responses, 2, false, displayLive.round2ClearedAt).length;
  const surveyFakeCount = responses.filter((r) => r.round === 2 && r.fake === true).length;

  return (
    <div className="flex min-h-screen flex-col bg-[#EDE2C8] text-[#1F1A17] lg:h-screen lg:overflow-hidden">
      {/* Slim Top Status Bar */}
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#C8963E]/40 bg-[#F6EEDC] px-4 py-1.5">
        <div className="flex items-center gap-3">
          <a
            href="#/"
            className="font-display text-lg font-bold text-[#B3261E] hover:underline"
            title="Về trang chọn màn hình"
          >
            Trang văn · Điều hành
          </a>

          {showTimer && (
            <div className="inline-flex items-center gap-1.5 rounded-lg border border-[#C8963E]/50 bg-white px-2.5 py-1 text-xs font-bold tabular-nums">
              <Timer className="h-3.5 w-3.5 text-[#2F6F6B]" />
              <span>{formatSecondsClock(elapsedSeconds)}</span>
            </div>
          )}

          {displayLive.rehearsalMode && (
            <span className="rounded-lg bg-[#C8963E]/25 px-2 py-0.5 text-xs font-bold text-[#7C2D12]">
              Diễn tập
            </span>
          )}
        </div>

        {/* Status Badges + Edit toggle + Help + Tools Drawer Toggle */}
        <div className="flex flex-wrap items-center gap-2">
          <span
            data-testid="status-firestore"
            title={
              backendMode === 'firebase'
                ? 'Đã kết nối Firestore thời gian thực'
                : warningMessage || 'Đang đồng bộ cục bộ qua BroadcastChannel'
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#1F1A17]/15 bg-white px-2.5 py-1 text-xs font-semibold"
          >
            <span
              className={`h-2 w-2 rounded-full ${
                backendMode === 'firebase'
                  ? 'bg-emerald-600'
                  : backendMode === 'connecting'
                    ? 'bg-amber-500'
                    : 'bg-[#B3261E]'
              }`}
            />
            <span>{backendMode === 'firebase' ? 'Firestore' : 'Cục bộ'}</span>
          </span>

          <span
            data-testid="status-projector"
            title={
              projectorConnected
                ? 'Màn CHIẾU đang mở và đồng bộ'
                : 'Chưa phát hiện tab Màn CHIẾU đang chạy'
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#1F1A17]/15 bg-white px-2.5 py-1 text-xs font-semibold"
          >
            <span
              className={`h-2 w-2 rounded-full ${
                projectorConnected ? 'bg-emerald-600' : 'bg-[#1F1A17]/30'
              }`}
            />
            <span>{projectorConnected ? 'Màn CHIẾU: Kết nối' : 'Màn CHIẾU: Chờ'}</span>
          </span>

          <span
            data-testid="status-surveys"
            className="hidden items-center gap-2 rounded-lg border border-[#1F1A17]/15 bg-white px-2.5 py-1 text-xs font-semibold tabular-nums sm:inline-flex"
            title="Trạng thái khảo sát (mở Công cụ để bật/tắt)"
          >
            <span className={displayLive.round2Open ? 'font-bold text-[#2F6F6B]' : 'text-[#1F1A17]/70'}>
              Cam kết hành động: {displayLive.round2Open ? 'MỞ' : 'ĐÓNG'} ({surveyRealCount}
              {displayLive.rehearsalMode && surveyFakeCount > 0 ? `+${surveyFakeCount}` : ''})
            </span>
          </span>

          {projectorConnected && !projectorAudioUnlocked && displayLive.soundEnabled !== false && (
            <span
              data-testid="status-projector-audio-warning"
              title="Trình duyệt trên màn CHIẾU chưa được nhấp chuột để kích hoạt âm thanh"
              className="hidden items-center gap-1 rounded-lg border border-[#C8963E]/60 bg-[#C8963E]/15 px-2.5 py-1 text-xs font-bold text-[#7C2D12] xl:inline-flex"
            >
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#B3261E]" />
              <span>Âm Chiếu chưa mở</span>
            </span>
          )}

          <span
            data-testid="console-fps-badge"
            title="Tốc độ khung hình hiện tại"
            className={`inline-flex items-center rounded-lg border bg-white px-2 py-1 text-xs font-bold tabular-nums ${
              activeFps > 0 && activeFps < 40
                ? 'border-[#B3261E]/45 text-[#B3261E]'
                : 'border-[#1F1A17]/15 text-[#1F1A17]/80'
            }`}
          >
            {activeFps > 0 ? `${activeFps} fps` : '-- fps'}
          </span>

          <button
            type="button"
            role="switch"
            aria-checked={smoothMode}
            data-testid="toggle-smooth-mode-btn"
            onClick={handleToggleSmoothMode}
            title="Giảm hiệu ứng hạt/xoáy/nghiêng 3D để chạy mượt hơn trên máy yếu (mặc định TẮT)"
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors ${
              smoothMode
                ? 'border-[#2F6F6B] bg-[#2F6F6B]/15 text-[#2F6F6B]'
                : 'border-[#1F1A17]/20 bg-white text-[#1F1A17] hover:bg-[#EDE2C8]'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${smoothMode ? 'bg-[#2F6F6B]' : 'bg-[#1F1A17]/30'}`}
            />
            <span>Chế độ mượt (nhẹ)</span>
          </button>

          <button
            type="button"
            data-testid="open-fullscreen-editor-btn"
            onClick={openFullScreenEditor}
            title="Mở Trình chỉnh sửa slide toàn màn hình (E)"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#C8963E] bg-[#FBF8F1] px-3.5 text-xs font-bold text-[#1F1A17] hover:bg-[#EDE2C8]"
          >
            <Pencil className="h-3.5 w-3.5" />
            <span>Chỉnh sửa (E)</span>
          </button>

          <ExportPptxButton
            live={displayLive}
            overrides={activeOverrides}
            assets={assets}
            responses={responses}
            variant="toolbar"
            testId="console-export-pptx-btn"
          />

          <button
            type="button"
            onClick={() => setShortcutsOpen(true)}
            aria-label="Xem danh sách phím tắt"
            title="Phím tắt bàn phím (?)"
            className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#1F1A17]/20 bg-white text-[#1F1A17] hover:bg-[#EDE2C8]"
          >
            <HelpCircle className="h-4 w-4" />
          </button>

          <button
            type="button"
            data-testid="open-tools-drawer-btn"
            onClick={() => setDrawerOpen((v) => !v)}
            title="Mở ngăn Công cụ (G)"
            className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-bold transition-colors ${
              drawerOpen
                ? 'bg-[#2F6F6B] text-white'
                : 'border border-[#C8963E] bg-[#FBF8F1] text-[#1F1A17] hover:bg-[#EDE2C8]'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <span>Công cụ (G)</span>
          </button>
        </div>
      </header>

      {/* Low FPS suggestion banner (>= 5s < 40fps) — never auto-enables */}
      {showSmoothSuggestion && !smoothMode && (
        <div
          data-testid="smooth-mode-suggestion"
          className="flex shrink-0 items-center justify-between gap-2 border-b border-[#C8963E]/45 bg-[#FEF3C7] px-4 py-1 text-xs font-semibold text-[#92400E]"
        >
          <span>Khung hình thấp (&lt; 40 fps) — bật Chế độ mượt?</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="accept-smooth-mode-suggestion-btn"
              onClick={() => setSmoothModeGlobal(true)}
              className="rounded-lg bg-[#2F6F6B] px-2.5 py-0.5 text-[11px] font-bold text-white hover:bg-[#245956]"
            >
              Bật Chế độ mượt
            </button>
            <button
              type="button"
              aria-label="Đóng gợi ý"
              onClick={() => {
                setShowSmoothSuggestion(false);
                setSuggestionDismissed(true);
              }}
              className="rounded p-0.5 text-[#92400E]/75 hover:bg-[#C8963E]/20"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Ultra-slim local fallback notice (single compact row) */}
      {warningMessage && (
        <div className="flex shrink-0 items-center gap-2 border-b border-[#B3261E]/20 bg-[#B3261E]/10 px-4 py-1 text-xs font-semibold text-[#B3261E]">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{warningMessage}</span>
        </div>
      )}

      {/* Main 2-Column Workspace (Left ~60%: Previews | Right ~40%: Speaker Notes) */}
      <main className="grid flex-1 grid-cols-1 gap-3 p-3 lg:min-h-0 lg:grid-cols-12 lg:overflow-hidden">
        {/* Left (~60% = 7/12): Live Slide Preview (large) + Next Slide Preview (smaller) */}
        <section
          aria-label="Khung xem trước slide"
          className="flex flex-col gap-2.5 lg:col-span-7 lg:min-h-0 lg:overflow-hidden"
        >
          {/* Large Live Slide Preview with swipe (disabled during editMode) + Blackout (B) & Laser (L) */}
          <div
            data-testid="live-preview-swipe-zone"
            onPointerDown={(e) => {
              if (laserMode) return;
              swipeStartRef.current = { x: e.clientX, y: e.clientY };
            }}
            onPointerUp={(e) => {
              const start = swipeStartRef.current;
              swipeStartRef.current = null;
              if (!start || laserMode) return;
              const gesture = classifySwipeGesture(e.clientX - start.x, e.clientY - start.y);
              if (gesture === 'next') handleNext();
              else if (gesture === 'prev') handlePrev();
            }}
            className="relative flex min-h-[220px] flex-[3] flex-col rounded-2xl border border-[#C8963E]/45 bg-[#F6EEDC] p-2.5 touch-pan-y lg:min-h-0"
          >
            <div className="mb-1.5 flex shrink-0 items-center justify-between gap-2 text-xs font-bold text-[#B3261E]">
              <span>
                SLIDE ĐANG CHIẾU ({currentIdx + 1}/{presentSlides.length})
              </span>
              <span className="truncate text-[#1F1A17]/65">
                {displayLive.blackout
                  ? 'Đang bật màn hình đen'
                  : laserMode
                    ? 'Di chuột trên khung để chiếu laze'
                    : displayLive.highlight > 0
                      ? `Đang nhấn mạnh thẻ ${displayLive.highlight}`
                      : 'Vuốt trái/phải để chuyển'}
              </span>
            </div>

            <div className="relative min-h-0 flex-1">
              {/* Corner floating small controls: Blackout (B) + Laser (L) */}
              <div
                onPointerDown={(e) => e.stopPropagation()}
                className="absolute top-2 right-2 z-20 flex items-center gap-1.5"
              >
                <button
                  type="button"
                  data-testid="toggle-blackout-btn"
                  onClick={handleToggleBlackout}
                  title="Bật / tắt màn hình đen (B)"
                  className={`inline-flex min-h-[44px] items-center gap-1 rounded-xl px-2.5 text-xs font-bold shadow-sm ${
                    displayLive.blackout
                      ? 'bg-[#1F1A17] text-[#C8963E]'
                      : 'border border-[#1F1A17]/25 bg-white/95 text-[#1F1A17] hover:bg-[#EDE2C8]'
                  }`}
                >
                  <Moon className="h-3.5 w-3.5" />
                  <span>Màn đen (B)</span>
                </button>
                <button
                  type="button"
                  data-testid="toggle-laser-btn"
                  onClick={handleToggleLaserMode}
                  title="Bật / tắt bút laze trên khung preview (L)"
                  className={`inline-flex min-h-[44px] items-center gap-1 rounded-xl px-2.5 text-xs font-bold shadow-sm ${
                    laserMode
                      ? 'bg-[#B3261E] text-white'
                      : 'border border-[#1F1A17]/25 bg-white/95 text-[#1F1A17] hover:bg-[#EDE2C8]'
                  }`}
                >
                  <Crosshair className="h-3.5 w-3.5" />
                  <span>Laze (L)</span>
                </button>
              </div>

              <MiniatureSlideFrame
                live={displayLive}
                overrides={activeOverrides}
                responses={responses}
                assets={assets}
                laserMode={laserMode}
                onFrameClick={
                  currentDef.id === 'video-ket' && !hasActiveVideo
                    ? () => setConsoleVideoModalOpen(true)
                    : undefined
                }
                onLaserMove={handleLaserMove}
                onLaserLeave={handleLaserLeave}
                onVideoMetaReady={(dur) => setVideoDurationSec(dur)}
                onVideoTimeReport={(sec) => {
                  if (seekDraft === null) setVideoCurrentSec(sec);
                }}
                onVideoEnded={handleVideoEnded}
              />
            </div>

            {isVideoSlide && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
                className="mt-2 shrink-0"
              >
                {hasActiveVideo ? (
                  <div
                    data-testid="console-video-controls"
                    className="space-y-1.5 rounded-xl border border-[#C8963E]/55 bg-[#FBF8F1] px-3 py-2 text-xs text-[#1F1A17]"
                  >
                    {projectorConnected &&
                      projectorVideoAudioBlocked &&
                      !displayLive.videoMuted && (
                        <div
                          data-testid="console-video-audio-blocked-warning"
                          className="flex items-center gap-1.5 rounded-lg border border-[#B3261E]/40 bg-[#B3261E]/10 px-2.5 py-1 text-[11px] font-bold text-[#B3261E]"
                        >
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>Màn Chiếu chưa bật âm thanh – bấm vào cửa sổ Chiếu một lần</span>
                        </div>
                      )}

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        data-testid="console-video-play-btn"
                        onClick={handleVideoTogglePlay}
                        title="Phát / Tạm dừng video (P)"
                        className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 font-bold text-white ${
                          displayLive.videoPlaying
                            ? 'bg-[#C8963E] hover:bg-[#b58431]'
                            : 'bg-[#2F6F6B] hover:bg-[#245956]'
                        }`}
                      >
                        {displayLive.videoPlaying ? (
                          <>
                            <Pause className="h-3.5 w-3.5" />
                            <span>Tạm dừng</span>
                          </>
                        ) : (
                          <>
                            <Play className="h-3.5 w-3.5" />
                            <span>Phát</span>
                          </>
                        )}
                      </button>

                      {videoEnded && (
                        <button
                          type="button"
                          data-testid="console-video-ended-replay-btn"
                          onClick={handleVideoRestart}
                          title="Phát lại từ đầu"
                          aria-label="Phát lại video"
                          className="inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border border-[#2F6F6B] bg-white text-[#2F6F6B] hover:bg-[#EDE2C8]"
                        >
                          <RotateCcw className="h-4 w-4" />
                        </button>
                      )}

                      <input
                        type="range"
                        aria-label="Thanh tiến độ video"
                        data-testid="console-video-seek-slider"
                        min={0}
                        max={Math.max(1, videoDurationSec || currentDef.localVideoMeta?.durationSec || 60)}
                        step={0.1}
                        value={Math.min(
                          Math.max(1, videoDurationSec || currentDef.localVideoMeta?.durationSec || 60),
                          seekDraft ?? videoCurrentSec
                        )}
                        onChange={(e) => setSeekDraft(Number(e.target.value))}
                        onPointerUp={(e) => {
                          if (seekDraft !== null) handleVideoSeekCommit(seekDraft);
                          e.currentTarget.blur();
                        }}
                        onMouseUp={(e) => {
                          if (seekDraft !== null) handleVideoSeekCommit(seekDraft);
                          e.currentTarget.blur();
                        }}
                        onTouchEnd={(e) => {
                          if (seekDraft !== null) handleVideoSeekCommit(seekDraft);
                          e.currentTarget.blur();
                        }}
                        onKeyUp={() => {
                          if (seekDraft !== null) handleVideoSeekCommit(seekDraft);
                        }}
                        className="min-w-[110px] flex-1 accent-[#2F6F6B]"
                      />

                      <span className="shrink-0 font-bold tabular-nums text-[#1F1A17]/80">
                        {formatVideoClock(seekDraft ?? videoCurrentSec)} /{' '}
                        {formatVideoClock(videoDurationSec || currentDef.localVideoMeta?.durationSec || 0)}
                      </span>

                      <button
                        type="button"
                        data-testid="console-video-mute-btn"
                        onClick={handleVideoToggleMute}
                        title="Tắt / bật tiếng video (M)"
                        aria-label={displayLive.videoMuted ? 'Bật tiếng video' : 'Tắt tiếng video'}
                        className={`inline-flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border ${
                          displayLive.videoMuted
                            ? 'border-[#B3261E] bg-[#B3261E]/10 text-[#B3261E]'
                            : 'border-[#1F1A17]/20 bg-white text-[#1F1A17] hover:bg-[#EDE2C8]'
                        }`}
                      >
                        {displayLive.videoMuted ? (
                          <VolumeX className="h-4 w-4" />
                        ) : (
                          <Volume2 className="h-4 w-4" />
                        )}
                      </button>

                      <input
                        type="range"
                        aria-label="Âm lượng video"
                        data-testid="console-video-volume-slider"
                        min={0}
                        max={100}
                        step={1}
                        value={volumeDraft ?? displayLive.videoVolume ?? 100}
                        onChange={(e) => setVolumeDraft(Number(e.target.value))}
                        onPointerUp={(e) => {
                          if (volumeDraft !== null) handleVideoVolumeCommit(volumeDraft);
                          e.currentTarget.blur();
                        }}
                        onMouseUp={(e) => {
                          if (volumeDraft !== null) handleVideoVolumeCommit(volumeDraft);
                          e.currentTarget.blur();
                        }}
                        onTouchEnd={(e) => {
                          if (volumeDraft !== null) handleVideoVolumeCommit(volumeDraft);
                          e.currentTarget.blur();
                        }}
                        onKeyUp={() => {
                          if (volumeDraft !== null) handleVideoVolumeCommit(volumeDraft);
                        }}
                        className="w-20 shrink-0 accent-[#2F6F6B]"
                      />

                      <button
                        type="button"
                        data-testid="console-video-restart-btn"
                        onClick={handleVideoRestart}
                        className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-[#1F1A17]/20 bg-white px-2.5 text-[11px] font-bold text-[#1F1A17] hover:bg-[#EDE2C8]"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        <span>Phát lại từ đầu</span>
                      </button>
                    </div>
                  </div>
                ) : currentDef.id === 'video-ket' ? (
                  <div
                    data-testid="console-closing-video-empty-warning"
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#C8963E] bg-[#FEF3C7] px-3 py-2 text-xs font-bold text-[#92400E]"
                  >
                    <button
                      type="button"
                      onClick={() => setConsoleVideoModalOpen(true)}
                      className="flex items-center gap-1.5 text-left hover:underline"
                    >
                      <AlertTriangle className="h-4 w-4 shrink-0 text-[#B45309]" />
                      <span>Chưa có video: bấm vào khung video để gắn</span>
                    </button>
                    <button
                      type="button"
                      data-testid="console-attach-closing-video-btn"
                      onClick={() => setConsoleVideoModalOpen(true)}
                      className="rounded-lg bg-[#2F6F6B] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#245956]"
                    >
                      Gắn video
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center justify-between rounded-xl border border-dashed border-[#C8963E]/55 bg-[#FBF8F1] px-3 py-1.5 text-[11px] font-semibold text-[#7C2D12]">
                    <span>Chưa gắn video mở đầu.</span>
                    <button
                      type="button"
                      onClick={openFullScreenEditor}
                      className="rounded-lg bg-[#2F6F6B] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#245956]"
                    >
                      Gắn video (E)
                    </button>
                  </div>
                )}
              </div>
            )}

            {currentDef.id === 'bia' && (
              <div
                data-testid="console-cover-live-status"
                className="mt-2 shrink-0 rounded-xl border border-[#C8963E]/55 bg-[#FBF8F1] px-3 py-1.5 text-[11px] font-medium tabular-nums text-[#7C2D12]/85"
              >
                {`Hiệu ứng bìa: ${coverLiveStatus.running ? 'đang chạy' : 'tạm dừng'} | Điện thoại: ${
                  coverLiveStatus.phoneActive ? 'trôi + nghiêng' : 'đứng yên'
                } | Icon: ${coverLiveStatus.iconsActive}/6 | fps: ${coverLiveStatus.fps}`}
              </div>
            )}

            {currentDef.id === 'ket-thuc' && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
                className="mt-2 flex shrink-0 flex-col gap-1 rounded-xl border border-[#C8963E]/55 bg-[#FBF8F1] px-3 py-1.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#7C2D12]">
                    Hiệu ứng bút lông vũ viết lời cảm ơn
                  </span>
                  <button
                    type="button"
                    data-testid="console-replay-quill-btn"
                    onClick={handleReplayClosingQuill}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#2F6F6B] px-3 font-bold text-white hover:bg-[#245956]"
                  >
                    <span>↻ Phát lại hiệu ứng bút</span>
                  </button>
                </div>
                <div
                  data-testid="console-closing-live-status"
                  className="text-[11px] font-medium tabular-nums text-[#7C2D12]/80"
                >
                  {`Mây: ${closingLiveStatus.cloudsRunning ? 'đang chạy' : 'tạm dừng'} | Chim Lạc: ${
                    closingLiveStatus.birdRunning ? 'đang chạy' : 'tạm dừng'
                  } | fps: ${closingLiveStatus.fps}`}
                </div>
                <div
                  data-testid="console-closing-cloud-status"
                  className="text-[11px] font-medium tabular-nums text-[#7C2D12]/80"
                >
                  {`Mây: ${closingLiveStatus.cloudsLoaded ?? 0}/${closingLiveStatus.cloudsTotal ?? 10} tải được | đang hiển thị: ${closingLiveStatus.cloudsVisible ?? 0}`}
                </div>
              </div>
            )}

            {showTransitionInspector && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                onPointerUp={(e) => e.stopPropagation()}
                data-testid="console-transition-inspector"
                className="mt-2 flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-[#C8963E]/55 bg-[#FBF8F1] px-3 py-1.5 text-[11px] font-semibold text-[#5A3A22]"
              >
                <span>
                  Chuyển cảnh kế tiếp:{' '}
                  <strong className="text-[#1F1A17]">
                    {nextPairTransition ? nextPairTransition.label : 'Không có'}
                  </strong>{' '}
                  | Slide kế:{' '}
                  <strong className="font-mono text-[#2F6F6B]">
                    {nextDef ? nextDef.id : '—'}
                  </strong>
                </span>
                {currentDef.id === 'thanh-vien' && (
                  <button
                    type="button"
                    data-testid="console-test-closing-video-transition-btn"
                    onClick={() => {
                      const target =
                        presentSlides.find((s) => s.id === 'video-ket') ??
                        resolvedSlides.find((s) => s.id === 'video-ket');
                      if (target) {
                        applySlideAndStep(
                          target.number,
                          getInitialStepForSlide(target.number, presentSlides)
                        );
                      }
                    }}
                    className="rounded-lg bg-[#2F6F6B] px-2.5 py-1 text-[11px] font-bold text-white hover:bg-[#245956]"
                  >
                    ▶ Thử chuyển cảnh sang Video kết
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Smaller Next Slide Preview */}
          <div className="flex min-h-[150px] flex-[2] flex-col rounded-2xl border border-[#C8963E]/40 bg-[#F6EEDC] p-2.5 lg:min-h-0">
            <div className="mb-1.5 flex shrink-0 items-center justify-between text-xs font-bold text-[#2F6F6B]">
              <span>
                {nextDef
                  ? `SLIDE KẾ TIẾP (${currentIdx + 2}/${presentSlides.length}): ${nextDef.shortName}`
                  : 'KẾT THÚC BÀI TRÌNH CHIẾU'}
              </span>
              {nextDef && (
                <span className="text-[11px] font-semibold text-[#1F1A17]/55">
                  {nextPairTransition?.label ?? nextDef.transitionMode ?? 'morph'}
                </span>
              )}
            </div>
            <div className="min-h-0 flex-1">
              {nextSlideLive ? (
                <MiniatureSlideFrame
                  live={nextSlideLive}
                  overrides={activeOverrides}
                  responses={responses}
                  assets={assets}
                  viewerStaticPreview={true}
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center rounded-xl border border-dashed border-[#C8963E]/45 bg-[#FBF8F1] text-sm font-medium text-[#1F1A17]/60">
                  Đã ở slide cuối cùng ({presentSlides.length}/{presentSlides.length})
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Right (~40% = 5/12): Speaker Notes + Next Step + Console-Only Verification (Editable in Edit mode) */}
        <section
          aria-label="Lời thuyết trình"
          className="flex flex-col rounded-2xl border border-[#C8963E]/45 bg-[#FBF8F1] p-4 shadow-xs lg:col-span-5 lg:min-h-0 lg:overflow-hidden"
        >
          <div className="mb-2.5 flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[#1F1A17]/10 pb-2.5">
            <div className="min-w-0">
              <div className="truncate text-xs font-bold uppercase tracking-wider text-[#B3261E]">
                Lời thuyết trình · Slide {currentIdx + 1}: {currentDef.title}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <label
                htmlFor="notes-size-slider"
                className="text-xs font-semibold tabular-nums text-[#1F1A17]/75"
              >
                Cỡ chữ ({notesFontSize}px)
              </label>
              <input
                id="notes-size-slider"
                type="range"
                min={18}
                max={36}
                value={notesFontSize}
                onChange={(e) => handleFontSizeChange(Number(e.target.value))}
                className="w-24 accent-[#2F6F6B]"
              />
            </div>
          </div>

          <div
            data-testid="next-step-preview"
            className="mb-3 shrink-0 rounded-xl border border-[#2F6F6B]/25 bg-[#2F6F6B]/10 px-3.5 py-2 text-xs font-bold text-[#2F6F6B]"
          >
            Bước kế tiếp sẽ hiện gì: <span className="text-[#1F1A17]">{nextActionPreview}</span>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto pr-1 lg:min-h-0">
            <div
              data-testid="console-speaker-notes"
              className="leading-relaxed font-medium text-[#1F1A17]"
              style={{ fontSize: `${notesFontSize}px` }}
            >
              {currentDef.speakerNotes.trim() ? (
                currentDef.speakerNotes
              ) : (
                <span className="text-base italic text-[#1F1A17]/50">
                  Chưa có lời thuyết trình (bấm ✏️ Chỉnh sửa hoặc phím E để nhập).
                </span>
              )}
            </div>

            <div
              data-testid="console-verification-note"
              className="flex items-start gap-2 rounded-xl border border-[#C8963E]/55 bg-[#F6EEDC] px-3.5 py-2.5 text-xs font-semibold text-[#7C2D12]"
            >
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#B3261E]" />
              <span>
                <strong>Ghi chú:</strong>{' '}
                {currentDef.verificationNotes?.trim() ? (
                  currentDef.verificationNotes
                ) : (
                  <span className="font-normal italic text-[#7C2D12]/65">
                    Chưa có ghi chú riêng cho slide này.
                  </span>
                )}
              </span>
            </div>
          </div>
        </section>
      </main>

      {/* Pinned Footer: Big Prev/Next (>= 56px) + Counter + Compact 12-Slide Quick-Jump Strip */}
      <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-[#C8963E]/40 bg-[#F6EEDC] px-4 py-2">
        <button
          type="button"
          onClick={handlePrev}
          disabled={
            currentIdx === 0 &&
            displayLive.step <= getInitialStepForSlide(currentDef.number, presentSlides)
          }
          title="Lùi bước hoặc slide trước (← hoặc PageUp)"
          className="inline-flex min-h-[56px] min-w-[132px] items-center justify-center gap-2 rounded-xl border border-[#1F1A17]/20 bg-white px-5 text-base font-bold text-[#1F1A17] hover:bg-[#EDE2C8] disabled:opacity-40"
        >
          ◀ Trước
        </button>

        <div className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
          <div
            data-testid="console-slide-counter"
            className="text-xs font-bold tabular-nums text-[#1F1A17]"
          >
            Slide {currentIdx + 1}/{presentSlides.length}
            {currentDef.stepsCount > 0 ? ` · Bước ${displayLive.step}/${currentDef.stepsCount}` : ''}
          </div>

          <div
            aria-label={`Chuyển nhanh ${presentSlides.length} slide`}
            className="flex max-w-full flex-wrap items-center justify-center gap-1"
          >
            {presentSlides.map((s, idx) => {
              const displayNum = idx + 1;
              const active = currentDef.number === s.number;
              const edited = hasSlideOverrides(activeOverrides, s.number);
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => handleJumpSlide(s.number)}
                  title={`Slide ${displayNum}: ${s.title}${edited ? ' (đã chỉnh sửa)' : ''}`}
                  aria-label={`Đi tới Slide ${displayNum}: ${s.shortName}`}
                  aria-current={active ? 'step' : undefined}
                  className={`relative inline-flex h-8 min-w-[32px] items-center justify-center rounded-lg px-2 text-xs font-bold tabular-nums transition-colors ${
                    active
                      ? 'bg-[#2F6F6B] text-white shadow-xs'
                      : 'border border-[#1F1A17]/15 bg-white text-[#1F1A17] hover:bg-[#EDE2C8]'
                  }`}
                >
                  {displayNum}
                  {edited && (
                    <span
                      className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-[#C8963E] ring-1 ring-white"
                      aria-hidden="true"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <button
          type="button"
          onClick={handleNext}
          disabled={
            currentIdx >= presentSlides.length - 1 &&
            displayLive.step >= currentDef.stepsCount &&
            (currentDef.id !== 'ket-thuc' ||
              closingSequenceDone ||
              (displayLive.highlight ?? 0) >= 1)
          }
          title="Bước hoặc slide tiếp theo (→, Space hoặc PageDown)"
          className="inline-flex min-h-[56px] min-w-[132px] items-center justify-center gap-2 rounded-xl bg-[#B3261E] px-5 text-base font-bold text-white hover:bg-[#961f18] disabled:opacity-40"
        >
          Sau ▶
        </button>
      </footer>

      {/* Right Slide-Over Tools Drawer (CLOSED by default, toggled by G or button) */}
      <ToolsDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        live={displayLive}
        overrides={activeOverrides}
        assets={assets}
        responses={responses}
        surveyRealCount={surveyRealCount}
        surveyFakeCount={surveyFakeCount}
        projectorConnected={projectorConnected}
        projectorAudioUnlocked={projectorAudioUnlocked}
        onUpdateLive={applyOptimisticPatch}
        onSetHighlight={handleSetHighlight}
        onJumpToSlide={(num) => {
          handleJumpSlide(num);
          setDrawerOpen(false);
        }}
        showTimer={showTimer}
        onToggleTimer={() => setShowTimer((v) => !v)}
        elapsedSeconds={elapsedSeconds}
        timerRunning={timerRunning}
        onToggleTimerRun={() => setTimerRunning((v) => !v)}
        onResetTimer={() => {
          setElapsedSeconds(0);
          setTimerRunning(false);
        }}
        isFullscreen={isFullscreen}
        onToggleFullscreen={() => void handleToggleFullscreen()}
        currentPin={currentPin}
        onChangePin={(nextPin) => {
          safeSetStorage(PIN_STORAGE_KEY, nextPin);
          setCurrentPin(nextPin);
        }}
      />

      {/* Keyboard Shortcuts Help Modal (?) */}
      {shortcutsOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-[#1F1A17]/45"
            onClick={() => setShortcutsOpen(false)}
            aria-hidden="true"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Phím tắt điều hành"
            data-testid="shortcuts-modal"
            className="relative z-10 w-full max-w-md rounded-2xl border border-[#C8963E]/50 bg-[#FBF8F1] p-6 text-[#1F1A17] shadow-2xl"
          >
            <div className="mb-4 flex items-center justify-between border-b border-[#1F1A17]/10 pb-3">
              <h2 className="font-display text-xl font-bold text-[#B3261E]">Phím tắt điều hành</h2>
              <button
                type="button"
                onClick={() => setShortcutsOpen(false)}
                aria-label="Đóng bảng phím tắt"
                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl border border-[#1F1A17]/15 bg-white hover:bg-[#EDE2C8]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <ul className="space-y-2.5 text-sm">
              {[
                ['→ / Space / PageDown', 'Tiến 1 bước hoặc qua slide kế tiếp'],
                ['← / PageUp', 'Lùi 1 bước hoặc về slide trước'],
                ['P (slide Video)', 'Phát / tạm dừng video trên slide video'],
                ['M (slide Video)', 'Tắt / bật tiếng video trên slide video'],
                ['1 – 5', 'Nhấn mạnh thẻ tương ứng trên slide'],
                ['0 hoặc Esc', 'Bỏ nhấn mạnh (hoặc đóng hộp thoại đang mở)'],
                ['B', 'Bật / tắt màn hình đen'],
                ['L', 'Bật / tắt bút laze trên khung preview'],
                ['E', 'Mở Trình chỉnh sửa slide toàn màn hình'],
                ['G', 'Đóng / mở ngăn Công cụ'],
                ['F', 'Bật / tắt toàn màn hình'],
                ['?', 'Đóng / mở bảng phím tắt này']
              ].map(([keyLabel, desc]) => (
                <li key={keyLabel} className="flex items-center justify-between gap-3">
                  <span className="text-[#1F1A17]/85">{desc}</span>
                  <kbd className="shrink-0 rounded-lg border border-[#1F1A17]/20 bg-white px-2.5 py-1 font-mono text-xs font-bold text-[#1F1A17]">
                    {keyLabel}
                  </kbd>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
      {isVideoSlide && (
        <VideoModal
          open={consoleVideoModalOpen}
          onClose={() => setConsoleVideoModalOpen(false)}
          def={currentDef}
          onSavePatch={handleSaveConsoleVideoPatch}
        />
      )}
    </div>
  );
};

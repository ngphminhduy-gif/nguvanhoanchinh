import { onAuthStateChanged, signInAnonymously, type Unsubscribe } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch
} from 'firebase/firestore';
import {
  auth,
  buildFirestoreErrorInfo,
  db,
  isFirebaseConfigured,
  OperationType,
  testConnection
} from './firebase';
import {
  getAllCachedImageAssets,
  putCachedImageAsset,
  removeCachedImageAsset
} from './imageStorage';
import { ALLOWED_ASSET_SLOTS, SLIDES } from '../content/slides';
import type {
  ImageAssetRecord,
  ImageTransform,
  LivePresentationState,
  OverridesSaveStatus,
  PresentationOverrides,
  Round1Answers,
  Round2Answers,
  SharedAssetSlotId,
  SurveyResponseDoc,
  SurveyTimerStatus
} from '../types/survey';
import {
  EMPTY_OVERRIDES,
  sanitizeImageTransform,
  sanitizePresentationOverrides
} from '../utils/slideOverrides';
import { isReadOnlyShareHash } from '../utils/routing';
import { generateRehearsalResponses } from '../utils/surveyLogic';

const LOCAL_LIVE_KEY = 'nv12_live_state_v2';
const LOCAL_OVERRIDES_KEY = 'nv12_slide_overrides_v1';
const LOCAL_OVERRIDES_PENDING_KEY = 'nv12_overrides_pending_v1';
const LOCAL_RESPONSES_KEY = 'nv12_local_responses_v2';
const LOCAL_UID_KEY = 'nv12_anon_device_uid_v2';
const LOCAL_PROJECTOR_AUDIO_KEY = 'nv12_projector_audio_unlocked_v1';
const LOCAL_PROJECTOR_VIDEO_BLOCKED_KEY = 'nv12_projector_video_audio_blocked_v1';
const SUBMITTED_PREFIX = 'nv12_submitted_round_';
const CHANNEL_NAME = 'nv12_live_sync_channel_v2';

export type SyncBackendMode = 'connecting' | 'firebase' | 'local';

const DEFAULT_FIRST_SLIDE = SLIDES.find((s) => !s.hidden)?.number ?? SLIDES[0]?.number ?? 1;

export const DEFAULT_LIVE_STATE: LivePresentationState = {
  slide: DEFAULT_FIRST_SLIDE,
  step: 0,
  highlight: 0,
  blackout: false,
  round1Open: false,
  round2Open: false,
  surveyStatus: 'idle',
  closesAtMs: null,
  pausedRemainingMs: null,
  soundEnabled: true,
  soundVolume: 70,
  soundTestAt: 0,
  muteInRehearsal: true,
  groupName: 'Nhóm … · Lớp …',
  classSize: 40,
  publicUrl: '',
  rehearsalMode: false,
  laserActive: false,
  laserX: 0.5,
  laserY: 0.5,
  videoPlaying: false,
  videoTimeSec: 0,
  videoAnchorMs: 0,
  videoCommandSeq: 0,
  videoVolume: 100,
  videoMuted: false,
  updatedAtMs: 0
};

export interface SurveyStoreSnapshot {
  mode: SyncBackendMode;
  authUid: string | null;
  authErrorCode: string | null;
  warningMessage: string | null;
  hasLiveData: boolean;
  serverOffsetMs: number;
  projectorAudioUnlocked: boolean;
  projectorVideoAudioBlocked: boolean;
  live: LivePresentationState;
  overrides: PresentationOverrides;
  overridesSaveStatus: OverridesSaveStatus;
  responses: SurveyResponseDoc[];
  assets: Partial<Record<SharedAssetSlotId, ImageAssetRecord>>;
}

function safeStorageGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // ignore (e.g. in-app private browser restriction)
  }
}

function safeStorageRemove(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // ignore
  }
}

function getOrCreateLocalUid(): string {
  const existing = safeStorageGet(LOCAL_UID_KEY);
  if (existing) return existing;
  const generated = `local_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
  safeStorageSet(LOCAL_UID_KEY, generated);
  return generated;
}

function normalizeSurveyStatus(raw: unknown, round1Open: boolean): SurveyTimerStatus {
  if (raw === 'idle' || raw === 'running' || raw === 'paused' || raw === 'closed') {
    return raw;
  }
  return round1Open ? 'running' : 'idle';
}

function readLocalLiveState(): { hasSaved: boolean; state: LivePresentationState } {
  const raw = safeStorageGet(LOCAL_LIVE_KEY);
  if (!raw) return { hasSaved: false, state: { ...DEFAULT_LIVE_STATE } };
  try {
    const parsed = JSON.parse(raw) as Partial<LivePresentationState>;
    const round1Open = Boolean(parsed.round1Open);
    return {
      hasSaved: true,
      state: {
        slide: typeof parsed.slide === 'number' ? Math.max(1, Math.min(SLIDES.length, parsed.slide)) : DEFAULT_FIRST_SLIDE,
        step: typeof parsed.step === 'number' ? Math.max(0, Math.min(10, parsed.step)) : 0,
        highlight: typeof parsed.highlight === 'number' ? Math.max(0, Math.min(5, parsed.highlight)) : 0,
        blackout: Boolean(parsed.blackout),
        round1Open,
        round2Open: Boolean(parsed.round2Open),
        surveyStatus: normalizeSurveyStatus(parsed.surveyStatus, round1Open),
        closesAtMs: typeof parsed.closesAtMs === 'number' ? parsed.closesAtMs : null,
        pausedRemainingMs: typeof parsed.pausedRemainingMs === 'number' ? parsed.pausedRemainingMs : null,
        soundEnabled: typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : true,
        soundVolume:
          typeof parsed.soundVolume === 'number'
            ? Math.max(0, Math.min(100, parsed.soundVolume))
            : 70,
        soundTestAt: typeof parsed.soundTestAt === 'number' ? parsed.soundTestAt : 0,
        muteInRehearsal: typeof parsed.muteInRehearsal === 'boolean' ? parsed.muteInRehearsal : true,
        groupName: typeof parsed.groupName === 'string' ? parsed.groupName : DEFAULT_LIVE_STATE.groupName,
        classSize: typeof parsed.classSize === 'number' && parsed.classSize > 0 ? parsed.classSize : 40,
        publicUrl: typeof parsed.publicUrl === 'string' ? parsed.publicUrl : '',
        rehearsalMode: Boolean(parsed.rehearsalMode),
        round1ClearedAt: typeof parsed.round1ClearedAt === 'number' ? parsed.round1ClearedAt : undefined,
        round2ClearedAt: typeof parsed.round2ClearedAt === 'number' ? parsed.round2ClearedAt : undefined,
        laserActive: Boolean(parsed.laserActive),
        laserX: typeof parsed.laserX === 'number' ? parsed.laserX : 0.5,
        laserY: typeof parsed.laserY === 'number' ? parsed.laserY : 0.5,
        videoPlaying: Boolean(parsed.videoPlaying),
        videoTimeSec:
          typeof parsed.videoTimeSec === 'number' && Number.isFinite(parsed.videoTimeSec)
            ? Math.max(0, Math.min(7200, parsed.videoTimeSec))
            : 0,
        videoAnchorMs:
          typeof parsed.videoAnchorMs === 'number' && Number.isFinite(parsed.videoAnchorMs)
            ? Math.max(0, parsed.videoAnchorMs)
            : 0,
        videoCommandSeq:
          typeof parsed.videoCommandSeq === 'number' && Number.isFinite(parsed.videoCommandSeq)
            ? Math.max(0, Math.round(parsed.videoCommandSeq))
            : 0,
        videoVolume:
          typeof parsed.videoVolume === 'number' && Number.isFinite(parsed.videoVolume)
            ? Math.max(0, Math.min(100, Math.round(parsed.videoVolume)))
            : 100,
        videoMuted: Boolean(parsed.videoMuted),
        updatedAtMs: typeof parsed.updatedAtMs === 'number' ? parsed.updatedAtMs : Date.now()
      }
    };
  } catch {
    return { hasSaved: false, state: { ...DEFAULT_LIVE_STATE } };
  }
}

function writeLocalLiveState(next: LivePresentationState): void {
  safeStorageSet(LOCAL_LIVE_KEY, JSON.stringify(next));
}

function readLocalOverrides(): PresentationOverrides {
  const raw = safeStorageGet(LOCAL_OVERRIDES_KEY);
  if (!raw) return { ...EMPTY_OVERRIDES, slides: {} };
  try {
    return sanitizePresentationOverrides(JSON.parse(raw));
  } catch {
    return { ...EMPTY_OVERRIDES, slides: {} };
  }
}

function writeLocalOverrides(next: PresentationOverrides): void {
  safeStorageSet(LOCAL_OVERRIDES_KEY, JSON.stringify(next));
}

function readLocalResponses(): SurveyResponseDoc[] {
  const raw = safeStorageGet(LOCAL_RESPONSES_KEY);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SurveyResponseDoc[]) : [];
  } catch {
    return [];
  }
}

function writeLocalResponses(items: SurveyResponseDoc[]): void {
  safeStorageSet(LOCAL_RESPONSES_KEY, JSON.stringify(items));
}

export function hasLocalSubmittedRound(round: 1 | 2): boolean {
  return safeStorageGet(`${SUBMITTED_PREFIX}${round}`) === '1';
}

export function markLocalSubmittedRound(round: 1 | 2): void {
  safeStorageSet(`${SUBMITTED_PREFIX}${round}`, '1');
}

export function clearLocalSubmittedFlags(): void {
  safeStorageRemove(`${SUBMITTED_PREFIX}1`);
  safeStorageRemove(`${SUBMITTED_PREFIX}2`);
}

function extractAuthErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err && typeof (err as { code: unknown }).code === 'string') {
    return (err as { code: string }).code;
  }
  const msg = err instanceof Error ? err.message : String(err);
  const match = msg.match(/\((auth\/[a-zA-Z0-9_-]+)\)/);
  return match?.[1] ?? 'firebase-error';
}

class LivePresentationStore {
  private state: SurveyStoreSnapshot;
  private listeners = new Set<(snap: SurveyStoreSnapshot) => void>();
  private channel: BroadcastChannel | null = null;
  private initialized = false;
  private unsubLive: Unsubscribe | null = null;
  private unsubOverrides: Unsubscribe | null = null;
  private unsubResponses: Unsubscribe | null = null;
  private unsubAssets: Unsubscribe | null = null;
  private unsubProjector: Unsubscribe | null = null;
  private unsubAuth: Unsubscribe | null = null;
  private pendingLiveSync = false;
  private activeLiveWrites = 0;
  private legacyLiveStateRules = false;
  private legacyProjectorRules = false;
  private projectorDocDisabled = false;

  constructor() {
    const readOnly = isReadOnlyShareHash();
    const localLive = readOnly ? { hasSaved: false, state: { ...DEFAULT_LIVE_STATE } } : readLocalLiveState();
    this.state = {
      mode: isFirebaseConfigured ? 'connecting' : 'local',
      authUid: null,
      authErrorCode: null,
      warningMessage: isFirebaseConfigured
        ? null
        : 'Chưa cấu hình Firebase. Đang đồng bộ qua bộ nhớ trình duyệt (BroadcastChannel).',
      hasLiveData: localLive.hasSaved,
      serverOffsetMs: 0,
      projectorAudioUnlocked: safeStorageGet(LOCAL_PROJECTOR_AUDIO_KEY) === '1',
      projectorVideoAudioBlocked: safeStorageGet(LOCAL_PROJECTOR_VIDEO_BLOCKED_KEY) === '1',
      live: localLive.state,
      overrides: readLocalOverrides(),
      overridesSaveStatus: 'idle',
      responses: readLocalResponses(),
      assets: {}
    };
  }

  public getServerNowMs(): number {
    return Date.now() + this.state.serverOffsetMs;
  }

  private isReadOnlyRoute(): boolean {
    return isReadOnlyShareHash();
  }

  private emit(): void {
    const snapshot: SurveyStoreSnapshot = {
      ...this.state,
      live: { ...this.state.live },
      overrides: this.state.overrides,
      responses: [...this.state.responses],
      assets: { ...this.state.assets }
    };
    this.listeners.forEach((cb) => cb(snapshot));
  }

  private broadcast(payload: {
    type: 'live' | 'overrides' | 'responses' | 'assets' | 'projector-audio';
  }): void {
    try {
      this.channel?.postMessage(payload);
    } catch {
      // ignore
    }
  }

  private switchToLocalMode(warningMessage: string, errorCode: string | null = null): void {
    this.unsubLive?.();
    this.unsubOverrides?.();
    this.unsubResponses?.();
    this.unsubAssets?.();
    this.unsubProjector?.();
    this.unsubLive = null;
    this.unsubOverrides = null;
    this.unsubResponses = null;
    this.unsubAssets = null;
    this.unsubProjector = null;

    const readOnly = this.isReadOnlyRoute();
    const localLive = readOnly ? { hasSaved: false, state: { ...DEFAULT_LIVE_STATE } } : readLocalLiveState();
    this.state = {
      ...this.state,
      mode: 'local',
      authUid: getOrCreateLocalUid(),
      authErrorCode: errorCode,
      warningMessage,
      hasLiveData: localLive.hasSaved,
      live: localLive.state,
      overrides: readLocalOverrides(),
      responses: readLocalResponses()
    };
    this.emit();
  }

  public start(): void {
    if (this.initialized) return;
    this.initialized = true;

    void getAllCachedImageAssets().then((cached) => {
      if (Object.keys(cached).length > 0) {
        this.state = {
          ...this.state,
          assets: { ...cached, ...this.state.assets }
        };
        this.emit();
      }
    });

    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      this.channel = new BroadcastChannel(CHANNEL_NAME);
      this.channel.onmessage = (event) => {
        const msgType = (event.data as { type?: string } | null)?.type;
        if (msgType === 'live' && !this.isReadOnlyRoute()) {
          const localLive = readLocalLiveState();
          this.state = {
            ...this.state,
            hasLiveData: true,
            live: localLive.state
          };
          this.emit();
        } else if (msgType === 'overrides') {
          this.state = {
            ...this.state,
            overrides: readLocalOverrides()
          };
          this.emit();
        } else if (msgType === 'responses' && this.state.mode === 'local') {
          this.state = {
            ...this.state,
            responses: readLocalResponses()
          };
          this.emit();
        } else if (msgType === 'assets') {
          void getAllCachedImageAssets().then((cached) => {
            this.state = { ...this.state, assets: cached };
            this.emit();
          });
        } else if (msgType === 'projector-audio') {
          this.state = {
            ...this.state,
            projectorAudioUnlocked: safeStorageGet(LOCAL_PROJECTOR_AUDIO_KEY) === '1',
            projectorVideoAudioBlocked: safeStorageGet(LOCAL_PROJECTOR_VIDEO_BLOCKED_KEY) === '1'
          };
          this.emit();
        }
      };
    }

    if (typeof window !== 'undefined') {
      window.addEventListener('storage', (e) => {
        if (e.key === LOCAL_LIVE_KEY && !this.isReadOnlyRoute()) {
          const localLive = readLocalLiveState();
          this.state = {
            ...this.state,
            hasLiveData: true,
            live: localLive.state
          };
          this.emit();
        } else if (e.key === LOCAL_OVERRIDES_KEY) {
          this.state = {
            ...this.state,
            overrides: readLocalOverrides()
          };
          this.emit();
        } else if (e.key === LOCAL_RESPONSES_KEY && this.state.mode === 'local') {
          this.state = {
            ...this.state,
            responses: readLocalResponses()
          };
          this.emit();
        } else if (e.key === LOCAL_PROJECTOR_AUDIO_KEY) {
          this.state = {
            ...this.state,
            projectorAudioUnlocked: e.newValue === '1'
          };
          this.emit();
        } else if (e.key === LOCAL_PROJECTOR_VIDEO_BLOCKED_KEY) {
          this.state = {
            ...this.state,
            projectorVideoAudioBlocked: e.newValue === '1'
          };
          this.emit();
        }
      });

      window.addEventListener('online', () => {
        if (this.state.mode === 'firebase' && !this.isReadOnlyRoute()) {
          if (safeStorageGet(LOCAL_OVERRIDES_PENDING_KEY) === '1') {
            void this.saveOverrides(this.state.overrides);
          }
          if (this.pendingLiveSync) {
            void this.updateLiveState(this.state.live);
          }
        }
      });
    }

    if (!isFirebaseConfigured || !auth || !db) {
      this.switchToLocalMode(
        'Chưa cấu hình Firebase. Đang đồng bộ cục bộ giữa các cửa sổ cùng trình duyệt.'
      );
      return;
    }

    const connectTimeout = window.setTimeout(() => {
      if (this.state.mode === 'connecting') {
        this.switchToLocalMode(
          'Kết nối Firebase chậm. Đang tạm dùng đồng bộ cục bộ (BroadcastChannel).',
          'connect-timeout'
        );
      }
    }, 3500);

    void testConnection().then((ok) => {
      if (!ok && this.state.mode === 'connecting') {
        window.clearTimeout(connectTimeout);
        this.switchToLocalMode(
          'Không kết nối được máy chủ Firebase (ngoại tuyến). Đang dùng đồng bộ cục bộ.',
          'client-offline'
        );
      }
    });

    this.unsubAuth = onAuthStateChanged(auth, async (user) => {
      if (!user) {
        try {
          await signInAnonymously(auth!);
        } catch (err) {
          window.clearTimeout(connectTimeout);
          const code = extractAuthErrorCode(err);
          console.warn('Anonymous auth unavailable, falling back to local mode:', code);
          const friendly =
            code.includes('operation-not-allowed') || code.includes('admin-restricted-operation')
              ? 'Firebase chưa bật Đăng nhập ẩn danh (Anonymous). Đang dùng đồng bộ cục bộ (BroadcastChannel) trên cùng máy.'
              : 'Không thể đăng nhập ẩn danh Firebase. Đang dùng đồng bộ cục bộ.';
          this.switchToLocalMode(friendly, code);
        }
        return;
      }

      window.clearTimeout(connectTimeout);
      this.state = {
        ...this.state,
        mode: 'firebase',
        authUid: user.uid,
        authErrorCode: null,
        warningMessage: null
      };
      this.emit();
      void this.syncServerClock(user.uid);
      this.attachFirestoreListeners();
    });
  }

  private async syncServerClock(uid: string): Promise<void> {
    if (!db || this.isReadOnlyRoute()) return;
    try {
      const ref = doc(db, 'timeSync', uid);
      const t0 = Date.now();
      await setDoc(ref, { ts: serverTimestamp() });
      const t1 = Date.now();
      const snap = await getDocFromServer(ref);
      const data = snap.data();
      const tsRaw = data?.ts;
      const serverMs =
        tsRaw instanceof Timestamp
          ? tsRaw.toMillis()
          : tsRaw && typeof tsRaw.toMillis === 'function'
            ? tsRaw.toMillis()
            : null;
      if (typeof serverMs === 'number' && t1 - t0 < 4000) {
        const midClient = (t0 + t1) / 2;
        this.state = {
          ...this.state,
          serverOffsetMs: Math.round(serverMs - midClient)
        };
        this.emit();
      }
    } catch {
      // ignore if offline or rules disallow timeSync; falls back to client clock (0ms offset)
    }
  }

  public async reportProjectorAudioUnlocked(unlocked: boolean): Promise<void> {
    if (this.isReadOnlyRoute()) return;
    safeStorageSet(LOCAL_PROJECTOR_AUDIO_KEY, unlocked ? '1' : '0');
    if (this.state.projectorAudioUnlocked !== unlocked) {
      this.state = { ...this.state, projectorAudioUnlocked: unlocked };
      this.emit();
    }
    this.broadcast({ type: 'projector-audio' });
    if (this.state.mode === 'firebase' && db && !this.projectorDocDisabled) {
      try {
        await setDoc(
          doc(db, 'live', 'projector'),
          this.legacyProjectorRules
            ? { audioUnlocked: unlocked, updatedAt: serverTimestamp() }
            : {
                audioUnlocked: unlocked,
                videoAudioBlocked: this.state.projectorVideoAudioBlocked,
                updatedAt: serverTimestamp()
              }
        );
      } catch (err) {
        if (extractAuthErrorCode(err) === 'permission-denied') {
          if (!this.legacyProjectorRules) {
            this.legacyProjectorRules = true;
            try {
              await setDoc(doc(db, 'live', 'projector'), {
                audioUnlocked: unlocked,
                updatedAt: serverTimestamp()
              });
              return;
            } catch {
              this.projectorDocDisabled = true;
            }
          } else {
            this.projectorDocDisabled = true;
          }
        }
      }
    }
  }

  public async reportProjectorVideoAudioBlocked(blocked: boolean): Promise<void> {
    if (this.isReadOnlyRoute()) return;
    safeStorageSet(LOCAL_PROJECTOR_VIDEO_BLOCKED_KEY, blocked ? '1' : '0');
    if (this.state.projectorVideoAudioBlocked !== blocked) {
      this.state = { ...this.state, projectorVideoAudioBlocked: blocked };
      this.emit();
    }
    this.broadcast({ type: 'projector-audio' });
    if (this.state.mode === 'firebase' && db && !this.legacyProjectorRules && !this.projectorDocDisabled) {
      try {
        await setDoc(doc(db, 'live', 'projector'), {
          audioUnlocked: this.state.projectorAudioUnlocked,
          videoAudioBlocked: blocked,
          updatedAt: serverTimestamp()
        });
      } catch (err) {
        if (extractAuthErrorCode(err) === 'permission-denied') {
          this.legacyProjectorRules = true;
        }
      }
    }
  }

  private attachFirestoreListeners(): void {
    if (!db) return;

    this.unsubLive?.();
    this.unsubOverrides?.();
    this.unsubResponses?.();
    this.unsubAssets?.();
    this.unsubProjector?.();

    // Flush pending offline overrides if any (never from read-only #/xem route)
    if (!this.isReadOnlyRoute() && safeStorageGet(LOCAL_OVERRIDES_PENDING_KEY) === '1') {
      void this.saveOverrides(readLocalOverrides());
    }

    // Flush pending live/state edits queued before Firebase auth completed
    if (!this.isReadOnlyRoute() && this.pendingLiveSync) {
      void this.updateLiveState(this.state.live);
    }

    // 1. live/state (skipped on read-only #/xem route so viewer never syncs or reads presenter live state)
    if (!this.isReadOnlyRoute()) {
      const liveRef = doc(db, 'live', 'state');
      this.unsubLive = onSnapshot(
        liveRef,
        (snap) => {
          if (!snap.exists()) {
            return;
          }
          if (this.pendingLiveSync || this.activeLiveWrites > 0) {
            return;
          }
          const d = snap.data();
          const updatedAtRaw = d.updatedAt;
          const updatedAtMs =
            updatedAtRaw instanceof Timestamp
              ? updatedAtRaw.toMillis()
              : updatedAtRaw && typeof updatedAtRaw.toMillis === 'function'
                ? updatedAtRaw.toMillis()
                : Date.now();

          // Guard same-machine Projector tab against stale initial Firestore doc when Console just wrote via BroadcastChannel
          const localLive = this.state.live;
          const hasVeryRecentLocalWrite =
            this.state.hasLiveData &&
            localLive.updatedAtMs > 0 &&
            Date.now() - localLive.updatedAtMs < 5000;
          if (hasVeryRecentLocalWrite && updatedAtMs < localLive.updatedAtMs - 1000) {
            return;
          }

          const closesAtRaw = d.closesAt;
          const closesAtMs =
            closesAtRaw instanceof Timestamp
              ? closesAtRaw.toMillis()
              : closesAtRaw && typeof closesAtRaw.toMillis === 'function'
                ? closesAtRaw.toMillis()
                : typeof d.closesAtMs === 'number'
                  ? d.closesAtMs
                  : null;
          const round1Open = Boolean(d.round1Open);

          const hasRemoteSurveyFields = typeof d.surveyStatus === 'string';
          const hasRemoteSoundFields = typeof d.soundEnabled === 'boolean';
          const hasRemoteVideoFields = typeof d.videoCommandSeq === 'number';
          const nextLive: LivePresentationState = {
            slide: typeof d.slide === 'number' ? Math.max(1, Math.min(SLIDES.length, d.slide)) : DEFAULT_FIRST_SLIDE,
            step: typeof d.step === 'number' ? Math.max(0, Math.min(10, d.step)) : 0,
            highlight: typeof d.highlight === 'number' ? Math.max(0, Math.min(5, d.highlight)) : 0,
            blackout: Boolean(d.blackout),
            round1Open,
            round2Open: Boolean(d.round2Open),
            surveyStatus: hasRemoteSurveyFields
              ? normalizeSurveyStatus(d.surveyStatus, round1Open)
              : localLive.round1Open === round1Open && localLive.surveyStatus
                ? localLive.surveyStatus
                : normalizeSurveyStatus(undefined, round1Open),
            closesAtMs: hasRemoteSurveyFields ? closesAtMs : localLive.closesAtMs,
            pausedRemainingMs: hasRemoteSurveyFields
              ? typeof d.pausedRemainingMs === 'number'
                ? Math.max(0, d.pausedRemainingMs)
                : null
              : localLive.pausedRemainingMs,
            soundEnabled: hasRemoteSoundFields ? Boolean(d.soundEnabled) : localLive.soundEnabled,
            soundVolume: hasRemoteSoundFields
              ? typeof d.soundVolume === 'number'
                ? Math.max(0, Math.min(100, d.soundVolume))
                : 70
              : localLive.soundVolume,
            soundTestAt: hasRemoteSoundFields
              ? typeof d.soundTestAt === 'number'
                ? d.soundTestAt
                : 0
              : localLive.soundTestAt,
            muteInRehearsal:
              typeof d.muteInRehearsal === 'boolean'
                ? d.muteInRehearsal
                : localLive.muteInRehearsal,
            groupName: typeof d.groupName === 'string' ? d.groupName : DEFAULT_LIVE_STATE.groupName,
            classSize: typeof d.classSize === 'number' ? d.classSize : 40,
            publicUrl: typeof d.publicUrl === 'string' ? d.publicUrl : '',
            rehearsalMode: Boolean(d.rehearsalMode),
            round1ClearedAt: typeof d.round1ClearedAt === 'number' ? d.round1ClearedAt : undefined,
            round2ClearedAt: typeof d.round2ClearedAt === 'number' ? d.round2ClearedAt : undefined,
            laserActive: Boolean(d.laserActive),
            laserX: typeof d.laserX === 'number' ? d.laserX : 0.5,
            laserY: typeof d.laserY === 'number' ? d.laserY : 0.5,
            videoPlaying: hasRemoteVideoFields ? Boolean(d.videoPlaying) : Boolean(localLive.videoPlaying),
            videoTimeSec: hasRemoteVideoFields
              ? typeof d.videoTimeSec === 'number' && Number.isFinite(d.videoTimeSec)
                ? Math.max(0, Math.min(7200, d.videoTimeSec))
                : 0
              : localLive.videoTimeSec ?? 0,
            videoAnchorMs: hasRemoteVideoFields
              ? typeof d.videoAnchorMs === 'number' && Number.isFinite(d.videoAnchorMs)
                ? Math.max(0, d.videoAnchorMs)
                : 0
              : localLive.videoAnchorMs ?? 0,
            videoCommandSeq: hasRemoteVideoFields
              ? Math.max(0, Math.round(d.videoCommandSeq as number))
              : localLive.videoCommandSeq ?? 0,
            videoVolume: hasRemoteVideoFields
              ? typeof d.videoVolume === 'number' && Number.isFinite(d.videoVolume)
                ? Math.max(0, Math.min(100, Math.round(d.videoVolume)))
                : 100
              : localLive.videoVolume ?? 100,
            videoMuted: hasRemoteVideoFields ? Boolean(d.videoMuted) : Boolean(localLive.videoMuted),
            updatedAtMs
          };

          writeLocalLiveState(nextLive);
          this.state = {
            ...this.state,
            mode: 'firebase',
            hasLiveData: true,
            live: nextLive
          };
          this.emit();
        },
        (error) => {
          const info = buildFirestoreErrorInfo(error, OperationType.GET, 'live/state');
          console.error('Firestore Error:', JSON.stringify(info));
          this.switchToLocalMode(
            'Kết nối live/state Firebase gặp sự cố. Đã chuyển sang BroadcastChannel dự phòng.',
            extractAuthErrorCode(error)
          );
        }
      );

      // 1a. live/projector (projector audio unlock indicator)
      this.unsubProjector = onSnapshot(
        doc(db, 'live', 'projector'),
        (snap) => {
          if (!snap.exists()) return;
          const d = snap.data();
          const audioUnlocked = Boolean(d.audioUnlocked);
          const videoAudioBlocked = Boolean(d.videoAudioBlocked);
          safeStorageSet(LOCAL_PROJECTOR_AUDIO_KEY, audioUnlocked ? '1' : '0');
          safeStorageSet(LOCAL_PROJECTOR_VIDEO_BLOCKED_KEY, videoAudioBlocked ? '1' : '0');
          if (
            this.state.projectorAudioUnlocked !== audioUnlocked ||
            this.state.projectorVideoAudioBlocked !== videoAudioBlocked
          ) {
            this.state = {
              ...this.state,
              projectorAudioUnlocked: audioUnlocked,
              projectorVideoAudioBlocked: videoAudioBlocked
            };
            this.emit();
          }
        },
        () => {
          // non-fatal
        }
      );
    }

    // 1b. live/overrides
    const overridesRef = doc(db, 'live', 'overrides');
    this.unsubOverrides = onSnapshot(
      overridesRef,
      (snap) => {
        if (!snap.exists()) return;
        const d = snap.data();
        if (typeof d.slidesJson !== 'string') return;
        try {
          const parsed = sanitizePresentationOverrides(JSON.parse(d.slidesJson));
          if (typeof d.groupName === 'string') {
            parsed.groupName = d.groupName;
          }
          const updatedAtRaw = d.updatedAt;
          if (updatedAtRaw instanceof Timestamp) {
            parsed.updatedAtMs = updatedAtRaw.toMillis();
          }
          // Keep newer local pending changes if offline queue hasn't flushed yet
          if (!this.isReadOnlyRoute() && safeStorageGet(LOCAL_OVERRIDES_PENDING_KEY) === '1') {
            const local = readLocalOverrides();
            if (local.updatedAtMs > parsed.updatedAtMs) return;
          }
          if (!this.isReadOnlyRoute()) {
            writeLocalOverrides(parsed);
          }
          this.state = { ...this.state, overrides: parsed };
          this.emit();
        } catch {
          // ignore malformed remote json
        }
      },
      (error) => {
        const info = buildFirestoreErrorInfo(error, OperationType.GET, 'live/overrides');
        console.error('Firestore Error:', JSON.stringify(info));
      }
    );

    // 2. responses
    const responsesQuery = query(collection(db, 'responses'), where('round', 'in', [1, 2]));
    this.unsubResponses = onSnapshot(
      responsesQuery,
      (querySnap) => {
        const docs: SurveyResponseDoc[] = [];
        querySnap.forEach((docSnap) => {
          const d = docSnap.data();
          const createdAtRaw = d.createdAt;
          let createdAtMs = Date.now();
          if (createdAtRaw instanceof Timestamp) {
            createdAtMs = createdAtRaw.toMillis();
          } else if (createdAtRaw && typeof createdAtRaw.toMillis === 'function') {
            createdAtMs = createdAtRaw.toMillis();
          }
          if (d.round === 1 || d.round === 2) {
            docs.push({
              id: docSnap.id,
              round: d.round,
              answers: d.answers,
              createdAtMs,
              fake: d.fake === true
            });
          }
        });
        this.state = { ...this.state, responses: docs };
        this.emit();
      },
      (error) => {
        const info = buildFirestoreErrorInfo(error, OperationType.LIST, 'responses');
        console.error('Firestore Error:', JSON.stringify(info));
        this.switchToLocalMode(
          'Không thể đồng bộ phản hồi từ Firebase. Đang chạy ở chế độ cục bộ.',
          extractAuthErrorCode(error)
        );
      }
    );

    // 3. shared assets (range query avoids Firestore 30-element 'in' limit across multi-frame slots)
    const assetsQuery = query(
      collection(db, 'assets'),
      where('slotId', '>=', 'slide'),
      where('slotId', '<', 'slidf')
    );
    this.unsubAssets = onSnapshot(
      assetsQuery,
      (querySnap) => {
        const nextAssets: Partial<Record<SharedAssetSlotId, ImageAssetRecord>> = {};
        querySnap.forEach((docSnap) => {
          const d = docSnap.data();
          const slotId = d.slotId as SharedAssetSlotId;
          if (ALLOWED_ASSET_SLOTS.includes(slotId)) {
            const record: ImageAssetRecord = {
              slotId,
              dataUrl: typeof d.dataUrl === 'string' ? d.dataUrl : '',
              caption: typeof d.caption === 'string' ? d.caption : '',
              ...(d.transform ? { transform: sanitizeImageTransform(d.transform) } : {}),
              updatedAt:
                d.updatedAt instanceof Timestamp
                  ? d.updatedAt.toMillis()
                  : Date.now()
            };
            nextAssets[slotId] = record;
            void putCachedImageAsset(record);
          }
        });
        this.state = { ...this.state, assets: nextAssets };
        this.emit();
      },
      (error) => {
        const info = buildFirestoreErrorInfo(error, OperationType.LIST, 'assets');
        console.error('Firestore Error:', JSON.stringify(info));
      }
    );
  }

  public subscribe(listener: (snap: SurveyStoreSnapshot) => void): () => void {
    this.start();
    this.listeners.add(listener);
    listener({
      ...this.state,
      live: { ...this.state.live },
      responses: [...this.state.responses],
      assets: { ...this.state.assets }
    });
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Called ONLY by Presenter Console (#/dieu-hanh)
   */
  public async updateLiveState(patch: Partial<LivePresentationState>): Promise<void> {
    if (this.isReadOnlyRoute()) return;
    const hasExplicitPatch = Object.keys(patch).length > 0;
    const nextLive: LivePresentationState = {
      ...this.state.live,
      ...patch,
      updatedAtMs: Date.now()
    };

    // Immediate local + BroadcastChannel sync so 2 windows on 1 machine react instantaneously
    writeLocalLiveState(nextLive);
    this.state = { ...this.state, hasLiveData: true, live: nextLive };
    this.emit();
    this.broadcast({ type: 'live' });

    if (this.state.mode !== 'firebase' || !db) {
      if (hasExplicitPatch) {
        this.pendingLiveSync = true;
      }
      return;
    }

    const effectiveStatus = normalizeSurveyStatus(nextLive.surveyStatus, Boolean(nextLive.round1Open));
    const compatPayload: Record<string, unknown> = {
      slide: Math.max(1, Math.min(SLIDES.length, Math.round(nextLive.slide))),
      step: Math.max(0, Math.min(10, Math.round(nextLive.step))),
      highlight: Math.max(0, Math.min(5, Math.round(nextLive.highlight ?? 0))),
      blackout: Boolean(nextLive.blackout),
      round1Open: Boolean(nextLive.round1Open),
      round2Open: Boolean(nextLive.round2Open),
      groupName: nextLive.groupName.slice(0, 120),
      classSize: Math.max(1, Math.min(500, Math.round(nextLive.classSize))),
      publicUrl: nextLive.publicUrl.slice(0, 500),
      rehearsalMode: Boolean(nextLive.rehearsalMode),
      laserActive: Boolean(nextLive.laserActive),
      laserX: Math.max(0, Math.min(1, Number(nextLive.laserX ?? 0.5))),
      laserY: Math.max(0, Math.min(1, Number(nextLive.laserY ?? 0.5))),
      updatedAt: serverTimestamp()
    };
    if (typeof nextLive.round1ClearedAt === 'number') {
      compatPayload.round1ClearedAt = nextLive.round1ClearedAt;
    }
    if (typeof nextLive.round2ClearedAt === 'number') {
      compatPayload.round2ClearedAt = nextLive.round2ClearedAt;
    }

    const fullPayload: Record<string, unknown> = {
      ...compatPayload,
      surveyStatus: effectiveStatus,
      soundEnabled: nextLive.soundEnabled !== false,
      soundVolume: Math.max(0, Math.min(100, Math.round(nextLive.soundVolume ?? 70))),
      muteInRehearsal: nextLive.muteInRehearsal !== false,
      videoPlaying: Boolean(nextLive.videoPlaying),
      videoTimeSec: Math.max(0, Math.min(7200, Number((nextLive.videoTimeSec ?? 0).toFixed(2)))),
      videoAnchorMs: Math.max(0, Math.round(nextLive.videoAnchorMs ?? 0)),
      videoCommandSeq: Math.max(0, Math.min(10000000, Math.round(nextLive.videoCommandSeq ?? 0))),
      videoVolume: Math.max(0, Math.min(100, Math.round(nextLive.videoVolume ?? 100))),
      videoMuted: Boolean(nextLive.videoMuted)
    };
    if (typeof nextLive.closesAtMs === 'number' && Number.isFinite(nextLive.closesAtMs)) {
      fullPayload.closesAt = Timestamp.fromMillis(Math.round(nextLive.closesAtMs));
    }
    if (typeof nextLive.pausedRemainingMs === 'number' && Number.isFinite(nextLive.pausedRemainingMs)) {
      fullPayload.pausedRemainingMs = Math.max(0, Math.round(nextLive.pausedRemainingMs));
    }
    if (typeof nextLive.soundTestAt === 'number' && nextLive.soundTestAt > 0) {
      fullPayload.soundTestAt = Math.round(nextLive.soundTestAt);
    }

    const payload = this.legacyLiveStateRules ? compatPayload : fullPayload;

    this.activeLiveWrites += 1;
    try {
      await setDoc(doc(db, 'live', 'state'), payload);
      this.pendingLiveSync = false;
    } catch (error) {
      const errCode = extractAuthErrorCode(error);
      if (!this.legacyLiveStateRules && errCode === 'permission-denied') {
        this.legacyLiveStateRules = true;
        try {
          await setDoc(doc(db, 'live', 'state'), compatPayload);
          this.pendingLiveSync = false;
          return;
        } catch (fallbackErr) {
          if (extractAuthErrorCode(fallbackErr) === 'permission-denied' && Number(compatPayload.slide) > 13) {
            console.warn('Live Firestore rules still limit slide <= 13; keeping local sync for slide', compatPayload.slide);
            return;
          }
          const fallbackInfo = buildFirestoreErrorInfo(fallbackErr, OperationType.WRITE, 'live/state');
          console.error('Firestore Error:', JSON.stringify(fallbackInfo));
        }
      } else if (errCode === 'permission-denied' && Number(compatPayload.slide) > 13) {
        console.warn('Live Firestore rules still limit slide <= 13; keeping local sync for slide', compatPayload.slide);
        return;
      } else {
        const info = buildFirestoreErrorInfo(error, OperationType.WRITE, 'live/state');
        console.error('Firestore Error:', JSON.stringify(info));
      }
      if (hasExplicitPatch) {
        this.pendingLiveSync = true;
      }
    } finally {
      this.activeLiveWrites = Math.max(0, this.activeLiveWrites - 1);
    }
  }

  public async saveOverrides(nextRaw: PresentationOverrides): Promise<boolean> {
    if (this.isReadOnlyRoute()) return false;
    const preservedShareFlag =
      typeof nextRaw.shareViewEnabled === 'boolean'
        ? nextRaw.shareViewEnabled
        : this.state.overrides.shareViewEnabled;
    const clean = sanitizePresentationOverrides({
      ...nextRaw,
      ...(typeof preservedShareFlag === 'boolean' ? { shareViewEnabled: preservedShareFlag } : {}),
      updatedAtMs: Date.now()
    });
    writeLocalOverrides(clean);
    this.state = {
      ...this.state,
      overrides: clean,
      overridesSaveStatus: 'saving'
    };
    this.emit();
    this.broadcast({ type: 'overrides' });

    if (typeof clean.groupName === 'string' && clean.groupName !== this.state.live.groupName) {
      void this.updateLiveState({ groupName: clean.groupName });
    }

    if (this.state.mode !== 'firebase' || !db) {
      safeStorageSet(LOCAL_OVERRIDES_PENDING_KEY, '1');
      this.state = { ...this.state, overridesSaveStatus: 'saved' };
      this.emit();
      return true;
    }

    try {
      const slidesJson = JSON.stringify(clean).slice(0, 295000);
      const payload: Record<string, unknown> = {
        slidesJson,
        updatedAt: serverTimestamp()
      };
      if (typeof clean.groupName === 'string') {
        payload.groupName = clean.groupName.slice(0, 80);
      }
      await setDoc(doc(db, 'live', 'overrides'), payload);
      safeStorageRemove(LOCAL_OVERRIDES_PENDING_KEY);
      this.state = { ...this.state, overridesSaveStatus: 'saved' };
      this.emit();
      return true;
    } catch (error) {
      const info = buildFirestoreErrorInfo(error, OperationType.WRITE, 'live/overrides');
      console.error('Firestore Error:', JSON.stringify(info));
      safeStorageSet(LOCAL_OVERRIDES_PENDING_KEY, '1');
      this.state = { ...this.state, overridesSaveStatus: 'error' };
      this.emit();
      return false;
    }
  }

  public async setShareViewEnabled(enabled: boolean): Promise<boolean> {
    if (this.isReadOnlyRoute()) return false;
    return this.saveOverrides({
      ...this.state.overrides,
      shareViewEnabled: enabled,
      updatedAtMs: Date.now()
    });
  }

  public async saveAsset(
    slotId: SharedAssetSlotId,
    dataUrl: string,
    caption: string,
    transform?: ImageTransform
  ): Promise<void> {
    if (this.isReadOnlyRoute()) return;
    const existingTransform = this.state.assets[slotId]?.transform;
    const finalTransform = transform
      ? sanitizeImageTransform(transform)
      : existingTransform
        ? sanitizeImageTransform(existingTransform)
        : undefined;

    const record: ImageAssetRecord = {
      slotId,
      dataUrl,
      caption: caption.slice(0, 300),
      ...(finalTransform ? { transform: finalTransform } : {}),
      updatedAt: Date.now()
    };
    await putCachedImageAsset(record);
    this.state = {
      ...this.state,
      assets: { ...this.state.assets, [slotId]: record }
    };
    this.emit();
    this.broadcast({ type: 'assets' });

    if (this.state.mode === 'firebase' && db) {
      try {
        const payload: Record<string, unknown> = {
          slotId,
          dataUrl,
          caption: record.caption,
          updatedAt: serverTimestamp()
        };
        if (finalTransform) {
          payload.transform = finalTransform;
        }
        await setDoc(doc(db, 'assets', slotId), payload);
      } catch (error) {
        if (extractAuthErrorCode(error) === 'permission-denied' && slotId.startsWith('slide_member_')) {
          console.warn(`Firestore rules not yet updated for ${slotId}; keeping local IndexedDB cache.`);
          return;
        }
        const info = buildFirestoreErrorInfo(error, OperationType.WRITE, `assets/${slotId}`);
        console.error('Firestore Error:', JSON.stringify(info));
      }
    }
  }

  public async updateAssetCaption(slotId: SharedAssetSlotId, caption: string): Promise<void> {
    if (this.isReadOnlyRoute()) return;
    const existing = this.state.assets[slotId];
    if (!existing) return;
    await this.saveAsset(slotId, existing.dataUrl, caption, existing.transform);
  }

  public async updateAssetTransform(
    slotId: SharedAssetSlotId,
    transform: ImageTransform
  ): Promise<void> {
    if (this.isReadOnlyRoute()) return;
    const existing = this.state.assets[slotId];
    if (!existing) return;
    await this.saveAsset(slotId, existing.dataUrl, existing.caption, transform);
  }

  public async deleteAsset(slotId: SharedAssetSlotId): Promise<void> {
    if (this.isReadOnlyRoute()) return;
    await removeCachedImageAsset(slotId);
    const nextAssets = { ...this.state.assets };
    delete nextAssets[slotId];
    this.state = { ...this.state, assets: nextAssets };
    this.emit();
    this.broadcast({ type: 'assets' });

    if (this.state.mode === 'firebase' && db) {
      try {
        await deleteDoc(doc(db, 'assets', slotId));
      } catch (error) {
        if (extractAuthErrorCode(error) === 'permission-denied' && slotId.startsWith('slide_member_')) {
          console.warn(`Firestore rules not yet updated for deleting ${slotId}; cleared locally.`);
          return;
        }
        const info = buildFirestoreErrorInfo(error, OperationType.DELETE, `assets/${slotId}`);
        console.error('Firestore Error:', JSON.stringify(info));
      }
    }
  }

  public async checkAlreadySubmitted(round: 1 | 2): Promise<boolean> {
    if (hasLocalSubmittedRound(round)) return true;
    if (this.state.mode !== 'firebase' || !db || !this.state.authUid) {
      return false;
    }
    const docId = `${round}_${this.state.authUid}`;
    try {
      const snap = await Promise.race([
        getDoc(doc(db, 'responses', docId)),
        new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 2500))
      ]);
      if (snap && snap.exists()) {
        markLocalSubmittedRound(round);
        return true;
      }
      return false;
    } catch (error) {
      const info = buildFirestoreErrorInfo(error, OperationType.GET, `responses/${docId}`);
      console.error('Firestore Error:', JSON.stringify(info));
      return false;
    }
  }

  public async submitStudentResponse(
    round: 1 | 2,
    answers: Round1Answers | Round2Answers
  ): Promise<{ ok: boolean; reason?: string; errorCode?: string }> {
    if (this.isReadOnlyRoute()) {
      return { ok: false, reason: 'read_only_route' };
    }
    const uid = this.state.authUid || getOrCreateLocalUid();
    const docId = `${round}_${uid}`;

    if (hasLocalSubmittedRound(round)) {
      return { ok: false, reason: 'already_submitted' };
    }

    if (this.state.mode !== 'firebase' || !db) {
      const current = readLocalResponses().filter((r) => r.id !== docId);
      const next: SurveyResponseDoc = {
        id: docId,
        round,
        answers,
        createdAtMs: Date.now(),
        fake: false
      };
      const updated = [...current, next];
      writeLocalResponses(updated);
      markLocalSubmittedRound(round);
      this.state = { ...this.state, responses: updated };
      this.emit();
      this.broadcast({ type: 'responses' });
      return { ok: true };
    }

    try {
      const ref = doc(db, 'responses', docId);
      const existingSnap = await getDoc(ref);
      if (existingSnap.exists()) {
        markLocalSubmittedRound(round);
        return { ok: false, reason: 'already_submitted' };
      }

      await setDoc(ref, {
        round,
        answers,
        createdAt: serverTimestamp()
      });
      markLocalSubmittedRound(round);
      return { ok: true };
    } catch (error) {
      const code = extractAuthErrorCode(error);
      const info = buildFirestoreErrorInfo(error, OperationType.CREATE, `responses/${docId}`);
      console.error('Firestore Error:', JSON.stringify(info));
      return {
        ok: false,
        reason: 'Không thể gửi câu trả lời lúc này. Vui lòng thử lại hoặc báo người điều hành.',
        errorCode: code
      };
    }
  }

  public async addRehearsalResponses(round: 1 | 2, count = 32): Promise<void> {
    if (this.isReadOnlyRoute()) return;
    const fakes = generateRehearsalResponses(round, count, Date.now());

    if (this.state.mode !== 'firebase' || !db) {
      const current = readLocalResponses();
      const updated = [...current, ...fakes];
      writeLocalResponses(updated);
      this.state = { ...this.state, responses: updated };
      this.emit();
      this.broadcast({ type: 'responses' });
      return;
    }

    try {
      const batch = writeBatch(db);
      for (const item of fakes) {
        batch.set(doc(db, 'responses', item.id), {
          round: item.round,
          answers: item.answers,
          fake: true,
          createdAt: serverTimestamp()
        });
      }
      await batch.commit();
    } catch (error) {
      const info = buildFirestoreErrorInfo(error, OperationType.WRITE, 'responses (fake batch)');
      console.error('Firestore Error:', JSON.stringify(info));
      const current = readLocalResponses();
      const updated = [...current, ...fakes];
      writeLocalResponses(updated);
      this.state = { ...this.state, responses: updated };
      this.emit();
      this.broadcast({ type: 'responses' });
    }
  }

  public async clearFakeResponses(round?: 1 | 2): Promise<void> {
    if (this.isReadOnlyRoute()) return;
    const targets = this.state.responses.filter(
      (r) => r.fake === true && (round ? r.round === round : true)
    );

    if (this.state.mode !== 'firebase' || !db) {
      const remaining = readLocalResponses().filter(
        (r) => !(r.fake === true && (round ? r.round === round : true))
      );
      writeLocalResponses(remaining);
      this.state = { ...this.state, responses: remaining };
      this.emit();
      this.broadcast({ type: 'responses' });
      return;
    }

    try {
      await Promise.all(targets.map((t) => deleteDoc(doc(db!, 'responses', t.id))));
    } catch (error) {
      const info = buildFirestoreErrorInfo(error, OperationType.DELETE, 'responses (fake cleanup)');
      console.error('Firestore Error:', JSON.stringify(info));
    }
  }

  public async clearAllResultsForRound(round: 1 | 2): Promise<void> {
    if (this.isReadOnlyRoute()) return;
    await this.clearFakeResponses(round);

    const now = this.getServerNowMs();
    if (this.state.mode !== 'firebase' || !db) {
      const remaining = readLocalResponses().filter((r) => r.round !== round);
      writeLocalResponses(remaining);
      this.state = { ...this.state, responses: remaining };
      clearLocalSubmittedFlags();
      this.broadcast({ type: 'responses' });
    }

    await this.updateLiveState(
      round === 1 ? { round1ClearedAt: now } : { round2ClearedAt: now }
    );
  }

  public async clearAllSurveyResults(): Promise<void> {
    if (this.isReadOnlyRoute()) return;
    await this.clearFakeResponses();

    const now = this.getServerNowMs();
    if (this.state.mode !== 'firebase' || !db) {
      writeLocalResponses([]);
      this.state = { ...this.state, responses: [] };
      clearLocalSubmittedFlags();
      this.broadcast({ type: 'responses' });
    }

    await this.updateLiveState({
      round1ClearedAt: now,
      round2ClearedAt: now
    });
  }
}

export const surveyStore = new LivePresentationStore();

import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Film, Pause, Play } from 'lucide-react';
import { BronzeDrumHero } from './Decor';
import { DigitalAccent } from './DigitalAccent';
import { useLocalVideo } from '../services/videoStorage';
import { MOTION_TOKENS } from '../styles/motionTokens';
import type {
  FormattedFieldValue,
  LivePresentationState,
  SlideDefinition,
  SlideOverridePatch,
  VideoSlotKey
} from '../types/survey';
import { buildYouTubeEmbedUrl, parseVideoSource } from '../utils/videoHelpers';
import { surveyStore } from '../services/surveyStore';

const INTRO_EASE = MOTION_TOKENS.ease;

type RenderEditableFn = (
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

export interface VideoSlideProps {
  def: SlideDefinition;
  live: LivePresentationState;
  viewerRole: 'projector' | 'console' | 'viewer';
  isActiveSlide: boolean;
  isNearVideoSlide?: boolean;
  /** Deprecated alias kept for backward compatibility */
  isNearOpening?: boolean;
  isStaticThumbnail?: boolean;
  isEditing: boolean;
  reduceMotion: boolean;
  titleMaxLen: number;
  subtitleMaxLen: number;
  sealMaxLen: number;
  renderEditable: RenderEditableFn;
  commitField: (
    field: keyof SlideOverridePatch,
    plainText: string,
    nextFmt: FormattedFieldValue,
    fmtKey?: string
  ) => void;
  projectorVideoAudioBlocked?: boolean;
  onVideoAudioBlocked?: (blocked: boolean) => void;
  onVideoMetaReady?: (durationSec: number) => void;
  onVideoTimeReport?: (currentSec: number) => void;
  onVideoEnded?: () => void;
  onOpenVideoModal?: () => void;
  /** When true (e.g. stepping back from ket-thuc to video-ket), seek & hold the last frame paused */
  restoreEndFrame?: boolean;
  /** When true on Projector (e.g. advancing from video-ket to ket-thuc), fade HTML5 audio <= 400ms before pause */
  fadeAudioOnExit?: boolean;
}

export type OpeningVideoSlideProps = VideoSlideProps;

export const VideoSlide: React.FC<VideoSlideProps> = ({
  def,
  live,
  viewerRole,
  isActiveSlide,
  isNearVideoSlide,
  isNearOpening,
  isStaticThumbnail = false,
  isEditing,
  reduceMotion,
  titleMaxLen,
  subtitleMaxLen,
  sealMaxLen,
  renderEditable,
  commitField,
  projectorVideoAudioBlocked = false,
  onVideoAudioBlocked,
  onVideoMetaReady,
  onVideoTimeReport,
  onVideoEnded,
  onOpenVideoModal,
  restoreEndFrame = false,
  fadeAudioOnExit = false
}) => {
  const slotKey: VideoSlotKey = def.id === 'video-ket' ? 'video-ket' : 'mo-dau';
  const isClosingVideo = slotKey === 'video-ket';
  const nearSlide = Boolean(isNearVideoSlide ?? isNearOpening);

  const shouldAnimate = Boolean(!reduceMotion && !isEditing);
  const ambientActive = Boolean(!reduceMotion && isActiveSlide && !isEditing);

  const parsedRemote = parseVideoSource(def.videoUrl);
  const hasRemoteVideo = parsedRemote.kind !== 'none';
  const isLocalOnlyMode = Boolean(!hasRemoteVideo && def.hasLocalVideo);

  // Lazy load IndexedDB Blob ONLY when on or adjacent to this video slide (not thumbnail / share viewer)
  const shouldLoadLocalBlob = Boolean(
    !isStaticThumbnail &&
      viewerRole !== 'viewer' &&
      isLocalOnlyMode &&
      (isActiveSlide || nearSlide)
  );
  const localVideo = useLocalVideo(slotKey, shouldLoadLocalBlob);

  const hasAttachedVideo = hasRemoteVideo || Boolean(def.hasLocalVideo);
  const videoSrc =
    parsedRemote.kind === 'url'
      ? parsedRemote.src
      : isLocalOnlyMode
        ? localVideo.objectUrl
        : null;

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const youtubeIframeRef = useRef<HTMLIFrameElement | null>(null);
  const lastCommandSeqRef = useRef<number>(-1);
  const reportedEndedSeqRef = useRef<number>(-1);
  const exitAudioFadeRafRef = useRef<number | null>(null);
  const appliedRestoreEndRef = useRef(false);

  // Local free-play state ONLY for #/xem read-only share viewer
  const [viewerPlaying, setViewerPlaying] = useState(false);

  useEffect(() => {
    if (!restoreEndFrame || !isActiveSlide) {
      appliedRestoreEndRef.current = false;
    }
  }, [restoreEndFrame, isActiveSlide]);

  // Cleanup <video> element and release media buffers on unmount or slide leave
  useEffect(() => {
    const vid = videoRef.current;
    return () => {
      if (exitAudioFadeRafRef.current !== null) {
        window.cancelAnimationFrame(exitAudioFadeRafRef.current);
        exitAudioFadeRafRef.current = null;
      }
      if (vid) {
        try {
          vid.pause();
          vid.removeAttribute('src');
          vid.load();
        } catch {
          // ignore
        }
      }
    };
  }, [videoSrc]);

  // Report known local duration to Console if already stored in metadata
  useEffect(() => {
    if (viewerRole === 'console' && !isEditing && def.localVideoMeta?.durationSec) {
      onVideoMetaReady?.(def.localVideoMeta.durationSec);
    }
  }, [viewerRole, isEditing, def.localVideoMeta?.durationSec, onVideoMetaReady]);

  // Synchronize HTML5 <video> for Projector and Console live preview
  useEffect(() => {
    if (isStaticThumbnail || isEditing || viewerRole === 'viewer') return;
    const vid = videoRef.current;
    if (!vid || !videoSrc) return;

    const cmdSeq = live.videoCommandSeq ?? 0;
    const isPlaying = Boolean(live.videoPlaying && isActiveSlide);
    const vol = Math.max(0, Math.min(1, (live.videoVolume ?? 100) / 100));

    if (isActiveSlide && exitAudioFadeRafRef.current !== null) {
      window.cancelAnimationFrame(exitAudioFadeRafRef.current);
      exitAudioFadeRafRef.current = null;
    }

    // Console preview stays muted to prevent echo with Projector speakers
    if (viewerRole === 'console') {
      vid.muted = true;
    } else if (isActiveSlide || !fadeAudioOnExit) {
      vid.volume = vol;
      vid.muted = Boolean(live.videoMuted || projectorVideoAudioBlocked);
    }

    let targetTime = Math.max(0, live.videoTimeSec ?? 0);
    if (isPlaying && (live.videoAnchorMs ?? 0) > 0) {
      const elapsedSec = Math.max(
        0,
        (surveyStore.getServerNowMs() - (live.videoAnchorMs ?? 0)) / 1000
      );
      targetTime += elapsedSec;
    }
    if (
      restoreEndFrame &&
      isActiveSlide &&
      !isPlaying &&
      targetTime === 0 &&
      Number.isFinite(vid.duration) &&
      vid.duration > 0
    ) {
      targetTime = Math.max(0, vid.duration - 0.04);
      appliedRestoreEndRef.current = true;
    }
    if (Number.isFinite(vid.duration) && vid.duration > 0) {
      targetTime = Math.min(vid.duration, targetTime);
    }

    const commandChanged = lastCommandSeqRef.current !== cmdSeq;
    lastCommandSeqRef.current = cmdSeq;

    const drift = Math.abs(vid.currentTime - targetTime);
    if ((isActiveSlide && (commandChanged || drift > 0.5)) || (!isActiveSlide && !fadeAudioOnExit && (commandChanged || drift > 0.5))) {
      try {
        vid.currentTime = targetTime;
      } catch {
        // ignore if metadata not loaded yet
      }
    }

    if (isPlaying) {
      if (vid.paused) {
        const playPromise = vid.play();
        if (playPromise && typeof playPromise.catch === 'function') {
          playPromise.catch((err: unknown) => {
            const errName =
              err && typeof err === 'object' && 'name' in err
                ? String((err as { name: unknown }).name)
                : '';
            if (viewerRole === 'projector' && !live.videoMuted && errName !== 'NotSupportedError') {
              vid.muted = true;
              onVideoAudioBlocked?.(true);
              void vid.play().catch(() => {});
            }
          });
        }
      }
    } else {
      if (!vid.paused) {
        if (viewerRole === 'projector' && fadeAudioOnExit && !isActiveSlide && !vid.muted && vid.volume > 0) {
          const startVol = vid.volume;
          const startTs = performance.now();
          const fadeMs = 380;
          const stepFade = (now: number) => {
            const progress = Math.min(1, (now - startTs) / fadeMs);
            try {
              vid.volume = Math.max(0, startVol * (1 - progress));
            } catch {
              // ignore
            }
            if (progress < 1) {
              exitAudioFadeRafRef.current = window.requestAnimationFrame(stepFade);
            } else {
              exitAudioFadeRafRef.current = null;
              try {
                vid.pause();
                vid.volume = 0;
              } catch {
                // ignore
              }
            }
          };
          exitAudioFadeRafRef.current = window.requestAnimationFrame(stepFade);
        } else {
          vid.pause();
        }
      }
    }
  }, [
    isStaticThumbnail,
    isEditing,
    viewerRole,
    videoSrc,
    isActiveSlide,
    live.videoPlaying,
    live.videoTimeSec,
    live.videoAnchorMs,
    live.videoCommandSeq,
    live.videoVolume,
    live.videoMuted,
    projectorVideoAudioBlocked,
    onVideoAudioBlocked,
    restoreEndFrame,
    fadeAudioOnExit
  ]);

  // Synchronize YouTube iframe via postMessage for Projector and Console
  useEffect(() => {
    if (
      isStaticThumbnail ||
      isEditing ||
      viewerRole === 'viewer' ||
      parsedRemote.kind !== 'youtube'
    ) {
      return;
    }
    const win = youtubeIframeRef.current?.contentWindow;
    if (!win) return;

    const postYt = (func: string, args: unknown[] = []) => {
      try {
        win.postMessage(JSON.stringify({ event: 'command', func, args }), '*');
      } catch {
        // ignore
      }
    };

    const isPlaying = Boolean(live.videoPlaying && isActiveSlide);
    let targetTime = Math.max(0, live.videoTimeSec ?? 0);
    if (isPlaying && (live.videoAnchorMs ?? 0) > 0) {
      targetTime += Math.max(
        0,
        (surveyStore.getServerNowMs() - (live.videoAnchorMs ?? 0)) / 1000
      );
    }

    if (viewerRole === 'console') {
      postYt('mute');
    } else {
      postYt('setVolume', [Math.max(0, Math.min(100, live.videoVolume ?? 100))]);
      postYt(live.videoMuted ? 'mute' : 'unMute');
    }

    postYt('seekTo', [targetTime, true]);
    if (isPlaying) {
      postYt('playVideo');
    } else {
      postYt('pauseVideo');
    }
  }, [
    isStaticThumbnail,
    isEditing,
    viewerRole,
    parsedRemote.kind,
    isActiveSlide,
    live.videoPlaying,
    live.videoTimeSec,
    live.videoAnchorMs,
    live.videoCommandSeq,
    live.videoVolume,
    live.videoMuted
  ]);

  // Smooth local time update ticker in Console preview while playing (NO Firestore writes)
  useEffect(() => {
    if (viewerRole !== 'console' || isEditing || !live.videoPlaying || !isActiveSlide) {
      return;
    }
    const id = window.setInterval(() => {
      const vid = videoRef.current;
      if (vid && Number.isFinite(vid.currentTime)) {
        onVideoTimeReport?.(vid.currentTime);
      } else if ((live.videoAnchorMs ?? 0) > 0) {
        const elapsed = Math.max(
          0,
          (surveyStore.getServerNowMs() - (live.videoAnchorMs ?? 0)) / 1000
        );
        onVideoTimeReport?.((live.videoTimeSec ?? 0) + elapsed);
      }
    }, 200);
    return () => window.clearInterval(id);
  }, [
    viewerRole,
    isEditing,
    isActiveSlide,
    live.videoPlaying,
    live.videoAnchorMs,
    live.videoTimeSec,
    onVideoTimeReport
  ]);

  const handleViewerTogglePlay = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      void vid
        .play()
        .then(() => setViewerPlaying(true))
        .catch(() => {});
    } else {
      vid.pause();
      setViewerPlaying(false);
    }
  };

  const fitClass = def.videoFit === 'cover' ? 'object-cover' : 'object-contain';
  const slideTestId = isClosingVideo ? 'closing-video-slide' : 'opening-video-slide';
  const frameTestId = isClosingVideo ? 'closing-video-frame' : 'opening-video-frame';
  const playerTestId = isClosingVideo ? 'closing-video-player' : 'opening-video-player';
  const editAriaLabel = isClosingVideo
    ? 'Mở bảng gắn và chỉnh sửa Video kết thúc'
    : 'Mở bảng gắn và chỉnh sửa Video mở đầu';

  const renderFullScreenVideo = () => {
    // 1. Read-only share viewer (#/xem) with local-only video
    if (viewerRole === 'viewer' && isLocalOnlyMode) {
      return (
        <div
          data-testid={isClosingVideo ? 'closing-video-local-only-viewer' : 'opening-video-local-only-viewer'}
          className="relative flex h-full w-full items-center justify-center bg-black"
        >
          {def.localVideoPoster && (
            <img
              src={def.localVideoPoster}
              alt={def.title}
              className={`h-full w-full ${fitClass}`}
            />
          )}
          <div className="absolute inset-x-0 bottom-6 flex justify-center px-6">
            <span className="rounded-2xl border border-[#C8963E]/65 bg-[#1F1A17]/90 px-7 py-3 text-[28px] font-bold text-[#F6EEDC] shadow-xl">
              Video chỉ phát khi trình chiếu
            </span>
          </div>
        </div>
      );
    }

    // 2. Static thumbnail preview (Editor left rail) -> poster only, no <video>
    if (isStaticThumbnail) {
      const posterSrc =
        parsedRemote.kind === 'youtube' ? parsedRemote.posterUrl : def.localVideoPoster;
      return (
        <div className="relative flex h-full w-full items-center justify-center bg-black">
          {posterSrc ? (
            <img
              src={posterSrc}
              alt={def.title}
              className={`h-full w-full ${fitClass}`}
            />
          ) : (
            <Film className="h-28 w-28 text-[#C8963E]/70" />
          )}
        </div>
      );
    }

    // 3. YouTube link attached -> full stage iframe + poster
    if (parsedRemote.kind === 'youtube') {
      const showYoutubePoster =
        viewerRole !== 'viewer' && !isEditing && !live.videoPlaying && (live.videoTimeSec ?? 0) === 0;
      return (
        <div className="relative h-full w-full bg-black">
          {!isEditing && (
            <iframe
              ref={youtubeIframeRef}
              src={buildYouTubeEmbedUrl(parsedRemote.youtubeId, viewerRole === 'viewer')}
              title={def.title}
              allow="autoplay; encrypted-media; picture-in-picture"
              className={`h-full w-full border-0 ${
                viewerRole === 'projector' ? 'pointer-events-none' : ''
              }`}
            />
          )}
          {(showYoutubePoster || isEditing) && (
            <img
              src={parsedRemote.posterUrl}
              alt={def.title}
              className={`pointer-events-none absolute inset-0 h-full w-full ${fitClass}`}
            />
          )}
        </div>
      );
    }

    // 4. HTML5 Video (direct mp4/webm URL, /assets/... project path, or IndexedDB local Blob)
    return (
      <div className="relative flex h-full w-full items-center justify-center bg-black">
        {videoSrc ? (
          <video
            ref={videoRef}
            data-testid={playerTestId}
            src={videoSrc}
            poster={def.localVideoPoster}
            preload="auto"
            playsInline
            muted={viewerRole === 'console' || isEditing || Boolean(live.videoMuted)}
            onClick={
              viewerRole === 'viewer'
                ? (e) => {
                    e.stopPropagation();
                    handleViewerTogglePlay();
                  }
                : undefined
            }
            onLoadedMetadata={(e) => {
              const vid = e.currentTarget;
              const dur = vid.duration;
              if (viewerRole === 'console' && !isEditing && Number.isFinite(dur) && dur > 0) {
                onVideoMetaReady?.(dur);
              }
              if (
                restoreEndFrame &&
                isActiveSlide &&
                !isEditing &&
                viewerRole !== 'viewer' &&
                !live.videoPlaying &&
                !appliedRestoreEndRef.current &&
                Number.isFinite(dur) &&
                dur > 0
              ) {
                appliedRestoreEndRef.current = true;
                const endPos = Math.max(0, dur - 0.04);
                try {
                  vid.currentTime = endPos;
                  vid.pause();
                } catch {
                  // ignore
                }
                if (viewerRole === 'console') {
                  onVideoTimeReport?.(endPos);
                }
              }
            }}
            onTimeUpdate={(e) => {
              if (viewerRole === 'console' && !isEditing) {
                onVideoTimeReport?.(e.currentTarget.currentTime);
              }
            }}
            onSeeked={(e) => {
              if (viewerRole === 'console' && !isEditing) {
                onVideoTimeReport?.(e.currentTarget.currentTime);
              }
            }}
            onEnded={(e) => {
              // Hold the last frame full-screen instead of resetting
              try {
                e.currentTarget.pause();
              } catch {
                // ignore
              }
              if (viewerRole === 'viewer') {
                setViewerPlaying(false);
              } else if (!isEditing) {
                const seq = live.videoCommandSeq ?? 0;
                if (reportedEndedSeqRef.current !== seq) {
                  reportedEndedSeqRef.current = seq;
                  onVideoEnded?.();
                }
              }
            }}
            className={`h-full w-full ${fitClass}`}
          />
        ) : def.localVideoPoster ? (
          <img
            src={def.localVideoPoster}
            alt={def.title}
            className={`h-full w-full ${fitClass}`}
          />
        ) : (
          <div className="flex flex-col items-center justify-center gap-4 px-8 text-center">
            <Film className="h-24 w-24 text-[#C8963E]/70" />
            <span className="text-[28px] font-semibold text-[#F6EEDC]/80">
              {localVideo.loading
                ? 'Đang nạp video…'
                : 'Video lưu trên máy chưa có sẵn ở trình duyệt này'}
            </span>
          </div>
        )}

        {/* Viewer-only free Play/Pause button on #/xem */}
        {viewerRole === 'viewer' && videoSrc && (
          <button
            type="button"
            data-testid="viewer-video-toggle-btn"
            onClick={(e) => {
              e.stopPropagation();
              handleViewerTogglePlay();
            }}
            aria-label={viewerPlaying ? 'Tạm dừng video' : 'Phát video'}
            className="absolute bottom-6 left-6 z-20 inline-flex items-center gap-3 rounded-2xl border border-[#C8963E]/70 bg-[#1F1A17]/85 px-6 py-3 text-[28px] font-bold text-[#F6EEDC] shadow-xl hover:bg-[#1F1A17]"
          >
            {viewerPlaying ? (
              <>
                <Pause className="h-7 w-7 text-[#C8963E]" />
                <span>Tạm dừng</span>
              </>
            ) : (
              <>
                <Play className="h-7 w-7 text-[#C8963E]" />
                <span>Phát video</span>
              </>
            )}
          </button>
        )}
      </div>
    );
  };

  // When video is attached: fill 100% of 16:9 stage on pure #000 black, no borders/corners/glow/seal/subtitle/drum
  if (hasAttachedVideo) {
    return (
      <div
        data-testid={slideTestId}
        className="relative h-full w-full overflow-hidden bg-black"
      >
        <motion.div
          data-testid={frameTestId}
          initial={shouldAnimate && !isStaticThumbnail ? { opacity: 0 } : false}
          animate={{ opacity: 1 }}
          transition={
            shouldAnimate && !isStaticThumbnail
              ? { duration: 0.3, ease: INTRO_EASE }
              : { duration: 0 }
          }
          onClick={
            isEditing && onOpenVideoModal
              ? (e) => {
                  e.stopPropagation();
                  onOpenVideoModal();
                }
              : undefined
          }
          role={isEditing && onOpenVideoModal ? 'button' : undefined}
          tabIndex={isEditing && onOpenVideoModal ? 0 : undefined}
          title={
            isEditing && onOpenVideoModal
              ? isClosingVideo
                ? 'Bấm để đổi / sửa Video kết thúc'
                : 'Bấm để đổi / sửa Video mở đầu'
              : undefined
          }
          onKeyDown={
            isEditing && onOpenVideoModal
              ? (e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onOpenVideoModal();
                  }
                }
              : undefined
          }
          aria-label={isEditing ? editAriaLabel : undefined}
          className={`relative h-full w-full bg-black ${isEditing ? 'cursor-pointer' : ''}`}
        >
          {renderFullScreenVideo()}
        </motion.div>
      </div>
    );
  }

  // Closing video waiting state (video-ket without attached video):
  // Pure #000 black background, centered bronze-gold 24px-rounded frame, dimmed bronze drum, cream 40px "Video kết thúc"
  if (isClosingVideo) {
    return (
      <div
        data-testid={slideTestId}
        className="relative flex h-full w-full items-center justify-center overflow-hidden bg-black text-[#F6EEDC]"
      >
        <div
          className="pointer-events-none absolute inset-0 z-0 flex items-center justify-center opacity-[0.11]"
          aria-hidden="true"
        >
          <BronzeDrumHero
            className="h-[980px] w-[980px]"
            spin={!reduceMotion}
            spinDurationSec={120}
            pauseSpin={!ambientActive}
          />
        </div>

        <div
          data-testid={frameTestId}
          onClick={
            isEditing && onOpenVideoModal
              ? (e) => {
                  e.stopPropagation();
                  onOpenVideoModal();
                }
              : undefined
          }
          role={isEditing && onOpenVideoModal ? 'button' : undefined}
          tabIndex={isEditing && onOpenVideoModal ? 0 : undefined}
          onKeyDown={
            isEditing && onOpenVideoModal
              ? (e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onOpenVideoModal();
                  }
                }
              : undefined
          }
          aria-label={isEditing ? editAriaLabel : undefined}
          style={{
            boxShadow:
              '0 0 64px rgba(200,150,62,0.16), inset 0 0 42px rgba(200,150,62,0.06)'
          }}
          className={`relative z-10 flex h-[720px] w-[1280px] shrink-0 flex-col items-center justify-center overflow-hidden rounded-[24px] border-[3.5px] border-[#C8963E]/85 bg-black/85 px-12 text-center ${
            isEditing
              ? 'cursor-pointer ring-offset-4 transition-shadow hover:ring-4 hover:ring-[#C8963E]'
              : ''
          }`}
        >
          <div
            className="pointer-events-none mb-6 flex items-center justify-center opacity-30"
            aria-hidden="true"
          >
            <BronzeDrumHero
              className="h-[180px] w-[180px]"
              spin={false}
            />
          </div>

          <div
            onClick={isEditing ? (e) => e.stopPropagation() : undefined}
            className="font-display text-[40px] leading-snug font-bold tracking-wide text-[#F6EEDC]"
          >
            {renderEditable(
              'title',
              def.title || 'Video kết thúc',
              titleMaxLen,
              (p, f) => commitField('title', p, f),
              {
                dark: true,
                singleLine: true,
                ariaLabel: 'Tiêu đề khung video kết thúc'
              }
            )}
          </div>

          {isEditing && (
            <button
              type="button"
              data-testid="add-video-placeholder-btn"
              onClick={(e) => {
                e.stopPropagation();
                onOpenVideoModal?.();
              }}
              className="mt-6 inline-flex items-center gap-2.5 rounded-full border-2 border-[#C8963E] bg-[#C8963E]/25 px-7 py-2.5 text-[24px] font-bold text-[#F6EEDC] shadow-lg transition-colors hover:bg-[#C8963E]/40"
            >
              <Film className="h-6 w-6 text-[#C8963E]" />
              <span>Thêm video</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  // No video attached on mo-dau: centered waiting frame with bronze gold border & drum backdrop
  return (
    <div
      data-testid={slideTestId}
      className="relative h-full w-full overflow-hidden text-[#F6EEDC]"
    >
      {/* Trống đồng vàng đồng cỡ lớn phía sau (mờ 9%, xoay rất chậm) */}
      <div
        className="pointer-events-none absolute inset-0 z-0 flex items-center justify-center opacity-[0.09]"
        aria-hidden="true"
      >
        <BronzeDrumHero
          className="h-[1040px] w-[1040px]"
          spin={!reduceMotion}
          spinDurationSec={120}
          pauseSpin={!ambientActive}
        />
      </div>

      {/* Các nét kết nối số vàng đồng mờ quanh trống đồng (chỉ khi chưa gắn video) */}
      <DigitalAccent
        variant="circuit"
        orientation="vertical"
        dark
        widthPx={64}
        heightPx={280}
        opacity={0.36}
        active={ambientActive}
        reducedMotion={reduceMotion}
        className="absolute top-[320px] left-[64px] z-[1]"
      />
      <DigitalAccent
        variant="pixels"
        dark
        widthPx={74}
        opacity={0.38}
        active={ambientActive}
        reducedMotion={reduceMotion}
        delaySec={0.6}
        className="absolute top-[190px] right-[64px] z-[1]"
      />
      <DigitalAccent
        variant="smartphone"
        dark
        widthPx={56}
        opacity={0.38}
        active={ambientActive}
        reducedMotion={reduceMotion}
        delaySec={1.2}
        className="absolute right-[72px] bottom-[156px] z-[1]"
      />

      {/* Bố cục chính 1920×1080 */}
      <div className="relative z-10 flex h-full w-full flex-col justify-between px-[80px] pt-[46px] pb-[48px]">
        {/* Góc trên trái: con dấu nhỏ */}
        <div className="flex shrink-0 items-center gap-4 self-start">
          <svg
            viewBox="0 0 110 48"
            className="h-10 w-[92px] shrink-0"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M 4 8 L 94 8 L 106 24 L 94 40 L 4 40 Z"
              fill="#B3261E"
              stroke="#C8963E"
              strokeWidth="2.5"
            />
            <path
              d="M 10 13 L 90 13 M 10 35 L 90 35"
              stroke="#C8963E"
              strokeWidth="1.2"
              strokeOpacity="0.8"
            />
            <polygon
              points="52,12 55.5,20.5 64,20.5 57.5,25.5 60,34 52,29 44,34 46.5,25.5 40,20.5 48.5,20.5"
              fill="#F6EEDC"
              stroke="#C8963E"
              strokeWidth="1"
            />
          </svg>

          <div className="inline-flex items-center border-2 border-[#E04F45] bg-[#B3261E]/22 px-4 py-1 text-[#FFD9D6] shadow-xs">
            <span className="font-display text-[28px] leading-tight font-extrabold tracking-wider">
              {renderEditable(
                'sealLabel',
                def.sealLabel,
                sealMaxLen,
                (p, f) => commitField('sealLabel', p, f),
                {
                  dark: true,
                  singleLine: true,
                  allowFormat: false,
                  ariaLabel: isClosingVideo
                    ? 'Nhãn con dấu Slide Video kết'
                    : 'Nhãn con dấu Slide Mở đầu'
                }
              )}
            </span>
          </div>
        </div>

        {/* Giữa slide: Khung video 16:9 (~1280×720), bo góc 24px, viền #C8963E draw-on + quầng sáng mềm */}
        <div className="my-auto flex items-center justify-center self-center">
          <div
            data-testid={frameTestId}
            onClick={
              isEditing && onOpenVideoModal
                ? (e) => {
                    e.stopPropagation();
                    onOpenVideoModal();
                  }
                : undefined
            }
            role={isEditing && onOpenVideoModal ? 'button' : undefined}
            tabIndex={isEditing && onOpenVideoModal ? 0 : undefined}
            onKeyDown={
              isEditing && onOpenVideoModal
                ? (e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      onOpenVideoModal();
                    }
                  }
                : undefined
            }
            aria-label={isEditing ? editAriaLabel : undefined}
            style={{
              background:
                'radial-gradient(circle at center, rgba(200,150,62,0.09) 0%, rgba(23,19,16,0.96) 70%, #14100E 100%)',
              boxShadow:
                '0 0 68px rgba(200,150,62,0.18), 0 24px 60px rgba(0,0,0,0.48), inset 0 0 40px rgba(200,150,62,0.05)'
            }}
            className={`relative flex h-[720px] w-[1280px] shrink-0 items-center justify-center overflow-hidden rounded-[24px] border border-[#C8963E]/25 ${
              isEditing ? 'cursor-pointer ring-offset-4 transition-shadow hover:ring-4 hover:ring-[#C8963E]' : ''
            }`}
          >
            <motion.div
              initial={shouldAnimate ? { scale: 0.96, opacity: 0 } : false}
              animate={{ scale: 1, opacity: 1 }}
              transition={
                shouldAnimate
                  ? { delay: 0.35, duration: 0.45, ease: INTRO_EASE }
                  : { duration: 0 }
              }
              style={{ willChange: shouldAnimate ? 'transform, opacity' : undefined }}
              className="relative z-10 flex flex-col items-center justify-center px-12 text-center"
            >
              <div
                className={`flex h-[132px] w-[132px] items-center justify-center rounded-full border-2 border-[#C8963E]/80 bg-[#C8963E]/12 shadow-[0_0_40px_rgba(200,150,62,0.22)] ${
                  !reduceMotion ? 'animate-intro-play-breathe' : ''
                }`}
                style={
                  !reduceMotion
                    ? { animationPlayState: ambientActive ? 'running' : 'paused' }
                    : undefined
                }
                aria-hidden="true"
              >
                <svg
                  viewBox="0 0 64 64"
                  className="ml-2 h-[64px] w-[64px] text-[#C8963E]"
                  fill="currentColor"
                >
                  <path d="M18 13.5C18 11.4 20.3 10.1 22.1 11.2L51.5 29.7C53.2 30.8 53.2 33.2 51.5 34.3L22.1 52.8C20.3 53.9 18 52.6 18 50.5V13.5Z" />
                </svg>
              </div>

              <div
                onClick={isEditing ? (e) => e.stopPropagation() : undefined}
                className="font-display mt-7 text-[48px] leading-tight font-bold tracking-wide text-[#F6EEDC]"
              >
                {renderEditable(
                  'title',
                  def.title,
                  titleMaxLen,
                  (p, f) => commitField('title', p, f),
                  {
                    dark: true,
                    singleLine: true,
                    ariaLabel: isClosingVideo
                      ? 'Tiêu đề khung video kết thúc'
                      : 'Tiêu đề khung video mở đầu'
                  }
                )}
              </div>

              {isEditing && isClosingVideo ? (
                <button
                  type="button"
                  data-testid="add-video-placeholder-btn"
                  onClick={(e) => {
                    e.stopPropagation();
                    onOpenVideoModal?.();
                  }}
                  className="mt-5 inline-flex items-center gap-2.5 rounded-full border-2 border-[#C8963E] bg-[#C8963E]/25 px-7 py-2.5 text-[24px] font-bold text-[#F6EEDC] shadow-lg transition-colors hover:bg-[#C8963E]/40"
                >
                  <Film className="h-6 w-6 text-[#C8963E]" />
                  <span>Thêm video</span>
                </button>
              ) : (
                isEditing && (
                  <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-[#C8963E]/70 bg-[#C8963E]/20 px-5 py-2 text-[22px] font-bold text-[#F6EEDC]">
                    <Film className="h-6 w-6 text-[#C8963E]" />
                    <span>Bấm vào khung để gắn Video</span>
                  </div>
                )
              )}
            </motion.div>

            {/* Viền vàng đồng #C8963E vẽ dần (draw-on 800ms) */}
            <svg
              viewBox="0 0 1280 720"
              className="pointer-events-none absolute inset-0 z-30 h-full w-full"
              fill="none"
              aria-hidden="true"
            >
              <motion.rect
                x="2"
                y="2"
                width="1276"
                height="716"
                rx="24"
                stroke="#C8963E"
                strokeWidth="3.5"
                initial={shouldAnimate ? { pathLength: 0, opacity: 0.35 } : { pathLength: 1, opacity: 1 }}
                animate={{ pathLength: 1, opacity: 1 }}
                transition={
                  shouldAnimate
                    ? {
                        pathLength: { duration: 0.8, ease: INTRO_EASE },
                        opacity: { duration: 0.3, ease: INTRO_EASE }
                      }
                    : { duration: 0 }
                }
              />
            </svg>
          </div>
        </div>

        {/* Dòng dưới khung >= 30px */}
        <div className="shrink-0 self-center text-center text-[32px] leading-snug font-semibold tracking-wide text-[#F6EEDC]/90">
          {renderEditable(
            'subtitle',
            def.subtitle ?? '',
            subtitleMaxLen,
            (p, f) => commitField('subtitle', p, f),
            {
              dark: true,
              singleLine: true,
              ariaLabel: isClosingVideo
                ? 'Thông tin tiết học Slide Video kết'
                : 'Thông tin tiết học Slide Mở đầu'
            }
          )}
        </div>
      </div>
    </div>
  );
};

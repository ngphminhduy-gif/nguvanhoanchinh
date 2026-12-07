import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Film,
  Link2,
  Pause,
  Play,
  RefreshCw,
  Trash2,
  Upload,
  X
} from 'lucide-react';
import {
  deleteLocalVideo,
  putLocalVideo,
  useLocalVideo
} from '../services/videoStorage';
import type { SlideDefinition, SlideOverridePatch, VideoSlotKey } from '../types/survey';
import {
  buildYouTubeEmbedUrl,
  formatFileSize,
  formatVideoClock,
  parseVideoSource,
  probeVideoFileAndPoster,
  validateLocalVideoFile,
  validateVideoUrlInput,
  WARN_LOCAL_VIDEO_BYTES
} from '../utils/videoHelpers';

export interface VideoModalProps {
  open: boolean;
  onClose: () => void;
  def: SlideDefinition;
  onSavePatch: (patch: Partial<SlideOverridePatch>) => void;
}

export type OpeningVideoModalProps = VideoModalProps;

export const VideoModal: React.FC<VideoModalProps> = ({
  open,
  onClose,
  def,
  onSavePatch
}) => {
  const slotKey: VideoSlotKey = def.id === 'video-ket' ? 'video-ket' : 'mo-dau';
  const isClosingVideo = slotKey === 'video-ket';

  const [urlInput, setUrlInput] = useState(def.videoUrl ?? '');
  const [urlError, setUrlError] = useState<string | null>(null);
  const [urlSavedMsg, setUrlSavedMsg] = useState<string | null>(null);

  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [sizeWarning, setSizeWarning] = useState<string | null>(null);

  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [previewDuration, setPreviewDuration] = useState<number>(
    def.localVideoMeta?.durationSec ?? 0
  );
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const urlInputRef = useRef<HTMLInputElement | null>(null);
  const previewVideoRef = useRef<HTMLVideoElement | null>(null);

  const parsedRemote = parseVideoSource(def.videoUrl);
  const isLocalActive = Boolean(def.hasLocalVideo && parsedRemote.kind === 'none');
  const localVideoState = useLocalVideo(slotKey, open && isLocalActive);

  useEffect(() => {
    if (!open) return;
    setUrlInput(def.videoUrl ?? '');
    setUrlError(null);
    setUrlSavedMsg(null);
    setUploadError(null);
    setPreviewError(null);
    setConfirmDelete(false);
    setPreviewPlaying(false);
    setPreviewDuration(def.localVideoMeta?.durationSec ?? 0);
    if (def.localVideoMeta && def.localVideoMeta.sizeBytes > WARN_LOCAL_VIDEO_BYTES) {
      setSizeWarning('Cảnh báo: Tệp lớn hơn 100MB có thể tải chậm hoặc tốn bộ nhớ khi trình chiếu.');
    } else {
      setSizeWarning(null);
    }
  }, [open, def.id, def.videoUrl, def.localVideoMeta]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const activeMediaSrc =
    parsedRemote.kind === 'url'
      ? parsedRemote.src
      : isLocalActive
        ? localVideoState.objectUrl
        : null;

  const hasAnyVideo =
    parsedRemote.kind !== 'none' ||
    Boolean(def.hasLocalVideo) ||
    Boolean(localVideoState.record);

  const displayFileName =
    parsedRemote.kind === 'youtube'
      ? `YouTube (${parsedRemote.youtubeId})`
      : parsedRemote.kind === 'url'
        ? parsedRemote.src.split('/').pop() || parsedRemote.src
        : def.localVideoMeta?.fileName ??
          localVideoState.record?.fileName ??
          'Video từ máy này';

  const displaySize =
    parsedRemote.kind === 'youtube'
      ? 'YouTube'
      : parsedRemote.kind === 'url'
        ? parsedRemote.isRelative
          ? 'Đường dẫn trong dự án'
          : 'Link trực tuyến'
        : formatFileSize(
            def.localVideoMeta?.sizeBytes ?? localVideoState.record?.sizeBytes ?? 0
          );

  const effectiveDuration =
    previewDuration > 0
      ? previewDuration
      : def.localVideoMeta?.durationSec ?? localVideoState.record?.durationSec ?? 0;

  const samplePath = isClosingVideo ? '/assets/video-ket.mp4' : '/assets/mo-dau.mp4';

  const handleSaveLink = (e: React.FormEvent) => {
    e.preventDefault();
    setUrlError(null);
    setUrlSavedMsg(null);
    const res = validateVideoUrlInput(urlInput);
    if (!res.valid) {
      setUrlError(res.error ?? 'Đường dẫn video không hợp lệ.');
      return;
    }
    if (!res.normalized) {
      setUrlError('Vui lòng dán link hoặc đường dẫn video trước khi lưu.');
      return;
    }

    setPreviewPlaying(false);
    setPreviewError(null);
    setPreviewDuration(0);
    setSizeWarning(null);
    void deleteLocalVideo(slotKey);
    onSavePatch({
      videoUrl: res.normalized,
      hidden: false,
      hasLocalVideo: false,
      localVideoPoster: undefined,
      localVideoMeta: undefined
    });
    setUrlSavedMsg('Đã lưu link video.');
    window.setTimeout(() => setUrlSavedMsg(null), 2200);
  };

  const handleLocalFileChange = async (file: File) => {
    setUploadError(null);
    setPreviewError(null);
    setUrlError(null);
    setUrlSavedMsg(null);

    const check = validateLocalVideoFile(file);
    if (!check.ok) {
      setUploadError(check.error ?? 'Tệp video không hợp lệ.');
      return;
    }
    setSizeWarning(check.warning ?? null);
    setUploadBusy(true);

    try {
      const { durationSec, posterDataUrl } = await probeVideoFileAndPoster(file);
      await putLocalVideo(slotKey, {
        blob: file,
        fileName: file.name,
        mimeType: file.type || (file.name.toLowerCase().endsWith('.webm') ? 'video/webm' : 'video/mp4'),
        sizeBytes: file.size,
        durationSec,
        posterDataUrl,
        updatedAt: Date.now()
      });

      setUrlInput('');
      setPreviewDuration(durationSec);
      setPreviewPlaying(false);
      onSavePatch({
        videoUrl: '',
        hidden: false,
        hasLocalVideo: true,
        localVideoPoster: posterDataUrl,
        localVideoMeta: {
          fileName: file.name.slice(0, 140),
          sizeBytes: file.size,
          durationSec
        }
      });
    } catch (err) {
      setUploadError(
        err instanceof Error
          ? err.message
          : 'Không thể đọc tệp video trên trình duyệt này.'
      );
    } finally {
      setUploadBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    setPreviewPlaying(false);
    setPreviewError(null);
    setSizeWarning(null);
    setUploadError(null);
    setUrlError(null);
    setUrlInput('');
    setConfirmDelete(false);
    await deleteLocalVideo(slotKey);
    onSavePatch({
      videoUrl: '',
      videoFit: undefined,
      hasLocalVideo: false,
      localVideoPoster: undefined,
      localVideoMeta: undefined
    });
  };

  const handleTogglePreviewPlay = () => {
    const vid = previewVideoRef.current;
    if (!vid) return;
    if (vid.paused) {
      void vid
        .play()
        .then(() => {
          setPreviewPlaying(true);
        })
        .catch(() => {
          setPreviewError('Trình duyệt không phát được định dạng video này.');
        });
    } else {
      vid.pause();
      setPreviewPlaying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div
        className="fixed inset-0 bg-[#1F1A17]/55 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />

      <div
        role="dialog"
        aria-modal="true"
        aria-label={isClosingVideo ? 'Video kết thúc' : 'Video'}
        data-testid={isClosingVideo ? 'closing-video-modal' : 'opening-video-modal'}
        className="relative z-10 flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#C8963E]/60 bg-[#FBF8F1] text-[#1F1A17] shadow-2xl"
      >
        <div className="flex shrink-0 items-center justify-between border-b border-[#C8963E]/35 bg-[#F6EEDC] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <Film className="h-5 w-5 text-[#B3261E]" />
            <h2 className="font-display text-lg font-extrabold text-[#B3261E]">
              {isClosingVideo ? 'Video kết thúc' : 'Video'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bảng Video"
            className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl border border-[#1F1A17]/15 bg-white hover:bg-[#EDE2C8]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-sm">
          {/* a) Dán link hoặc đường dẫn video */}
          <form
            onSubmit={handleSaveLink}
            className="space-y-2 rounded-2xl border border-[#C8963E]/40 bg-white p-4"
          >
            <label
              htmlFor="opening-video-url-input"
              className="flex items-center gap-1.5 text-xs font-bold text-[#1F1A17]"
            >
              <Link2 className="h-4 w-4 text-[#2F6F6B]" />
              <span>Dán link hoặc đường dẫn video</span>
            </label>
            <p className="text-xs text-[#1F1A17]/65">
              Hỗ trợ link .mp4/.webm trực tiếp, đường dẫn trong dự án (ví dụ{' '}
              <code className="rounded bg-[#EDE2C8] px-1 py-0.5 text-[11px]">{samplePath}</code>)
              hoặc link YouTube. Link sẽ lưu để mọi thiết bị đều thấy.
            </p>
            <div className="flex flex-wrap gap-2">
              <input
                ref={urlInputRef}
                id="opening-video-url-input"
                data-testid="video-url-input"
                type="text"
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  setUrlError(null);
                }}
                placeholder={`https://.../video.mp4, ${samplePath} hoặc link YouTube`}
                className="min-h-[42px] min-w-[220px] flex-1 rounded-xl border border-[#1F1A17]/20 bg-[#FBF8F1] px-3 text-xs text-[#1F1A17] focus:border-[#2F6F6B] focus:outline-none"
              />
              <button
                type="submit"
                data-testid="save-video-url-btn"
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#2F6F6B] px-4 text-xs font-bold text-white hover:bg-[#245956]"
              >
                <Check className="h-4 w-4" />
                <span>Lưu link</span>
              </button>
            </div>
            {urlError && (
              <p className="text-xs font-semibold text-[#B3261E]">{urlError}</p>
            )}
            {urlSavedMsg && (
              <p className="text-xs font-semibold text-[#2F6F6B]">{urlSavedMsg}</p>
            )}
          </form>

          {/* b) Tải video từ máy này */}
          <div className="space-y-2.5 rounded-2xl border border-[#C8963E]/40 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-[#1F1A17]">
                  Tải tệp video từ thiết bị (.mp4 H.264 hoặc .webm, tối đa 300MB)
                </div>
                <p className="mt-0.5 text-xs text-[#7C2D12]">
                  Chỉ phát trên máy/trình duyệt này; màn Chiếu phải mở cùng trình duyệt trên cùng máy.
                </p>
              </div>
              <button
                type="button"
                data-testid="upload-local-video-btn"
                disabled={uploadBusy}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#B3261E] px-4 text-xs font-bold text-white hover:bg-[#961f18] disabled:opacity-50"
              >
                <Upload className="h-4 w-4" />
                <span>{uploadBusy ? 'Đang nạp video…' : 'Tải video từ máy này'}</span>
              </button>
              <input
                ref={fileInputRef}
                data-testid="local-video-file-input"
                type="file"
                accept="video/mp4,video/webm,.mp4,.webm"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleLocalFileChange(file);
                  e.target.value = '';
                }}
              />
            </div>

            {uploadError && (
              <div className="flex items-start gap-2 rounded-xl border border-[#B3261E]/40 bg-[#B3261E]/10 px-3 py-2 text-xs font-semibold text-[#B3261E]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{uploadError}</span>
              </div>
            )}

            {sizeWarning && (
              <div className="flex items-start gap-2 rounded-xl border border-[#C8963E] bg-[#C8963E]/15 px-3 py-2 text-xs font-semibold text-[#7C2D12]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B3261E]" />
                <span>{sizeWarning}</span>
              </div>
            )}
          </div>

          {/* Tùy chọn riêng cho Video kết thúc */}
          {isClosingVideo && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between rounded-2xl border border-[#C8963E]/40 bg-white px-4 py-3">
                <div>
                  <span className="text-xs font-bold text-[#1F1A17]">
                    Bỏ qua slide này khi chưa có video
                  </span>
                  <p className="text-[11px] text-[#1F1A17]/65">
                    Mặc định TẮT: slide vẫn hiện khung chờ màu đen và giữ đúng thứ tự trình chiếu.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(def.skipIfNoVideo)}
                  data-testid="video-skip-empty-toggle"
                  onClick={() =>
                    onSavePatch({
                      skipIfNoVideo: !def.skipIfNoVideo
                    })
                  }
                  className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors ${
                    def.skipIfNoVideo
                      ? 'border-[#2F6F6B] bg-[#2F6F6B]'
                      : 'border-[#1F1A17]/25 bg-[#EDE2C8]'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                      def.skipIfNoVideo ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="flex items-center justify-between rounded-2xl border border-[#C8963E]/40 bg-white px-4 py-3">
                <div>
                  <span className="text-xs font-bold text-[#1F1A17]">
                    Tự chuyển sang bìa kết khi video kết thúc
                  </span>
                  <p className="text-[11px] text-[#1F1A17]/65">
                    Mặc định TẮT: giữ nguyên khung hình cuối cho đến khi người điều hành bấm Sau ▶.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={Boolean(def.autoAdvanceOnEnd)}
                  data-testid="video-auto-advance-toggle"
                  onClick={() =>
                    onSavePatch({
                      autoAdvanceOnEnd: !def.autoAdvanceOnEnd
                    })
                  }
                  className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors ${
                    def.autoAdvanceOnEnd
                      ? 'border-[#2F6F6B] bg-[#2F6F6B]'
                      : 'border-[#1F1A17]/25 bg-[#EDE2C8]'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                      def.autoAdvanceOnEnd ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            </div>
          )}

          {/* c) Xem trước + thông tin + Thay video / Xóa video */}
          {hasAnyVideo && (
            <div
              data-testid="video-preview-section"
              className="space-y-3 rounded-2xl border border-[#C8963E]/45 bg-white p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-xs font-bold text-[#1F1A17]">
                    {displayFileName}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-3 text-xs font-semibold text-[#1F1A17]/70 tabular-nums">
                    <span>
                      Thời lượng: {effectiveDuration > 0 ? formatVideoClock(effectiveDuration) : '--:--'}
                    </span>
                    <span>Dung lượng: {displaySize}</span>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="replace-video-btn"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#1F1A17]/20 bg-[#FBF8F1] px-3 text-xs font-bold hover:bg-[#EDE2C8]"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Thay video</span>
                  </button>
                  <button
                    type="button"
                    data-testid="delete-video-btn"
                    onClick={() => setConfirmDelete(true)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#B3261E]/40 bg-white px-3 text-xs font-bold text-[#B3261E] hover:bg-[#B3261E]/10"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Xóa video</span>
                  </button>
                </div>
              </div>

              {confirmDelete && (
                <div className="rounded-xl border border-[#B3261E]/40 bg-[#B3261E]/10 p-3 text-xs">
                  <p className="font-bold text-[#B3261E]">
                    {isClosingVideo
                      ? 'Xác nhận xóa video kết thúc này?'
                      : 'Xác nhận xóa video mở đầu này?'}
                  </p>
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      data-testid="confirm-delete-video-btn"
                      onClick={() => void handleConfirmDelete()}
                      className="min-h-[36px] rounded-lg bg-[#B3261E] px-3.5 font-bold text-white"
                    >
                      Xác nhận xóa
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="min-h-[36px] rounded-lg border border-[#1F1A17]/20 bg-white px-3.5 font-semibold"
                    >
                      Hủy
                    </button>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between rounded-xl border border-[#C8963E]/30 bg-[#FBF8F1] px-3 py-2">
                <div>
                  <span className="text-xs font-bold text-[#1F1A17]">
                    Hiển thị: {def.videoFit === 'cover' ? 'Phủ kín (cover)' : 'Vừa khung (contain)'}
                  </span>
                  <p className="text-[11px] text-[#1F1A17]/65">
                    Mặc định Vừa khung (giữ nguyên tỉ lệ video trên nền đen); bật để Phủ kín khung 16:9.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={def.videoFit === 'cover'}
                  data-testid="video-fit-toggle"
                  onClick={() =>
                    onSavePatch({
                      videoFit: def.videoFit === 'cover' ? 'contain' : 'cover'
                    })
                  }
                  className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors ${
                    def.videoFit === 'cover'
                      ? 'border-[#2F6F6B] bg-[#2F6F6B]'
                      : 'border-[#1F1A17]/25 bg-[#EDE2C8]'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                      def.videoFit === 'cover' ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="relative aspect-video w-full overflow-hidden bg-black">
                {parsedRemote.kind === 'youtube' ? (
                  <iframe
                    src={buildYouTubeEmbedUrl(parsedRemote.youtubeId, true)}
                    title={isClosingVideo ? 'Xem trước YouTube kết thúc' : 'Xem trước YouTube mở đầu'}
                    allow="autoplay; encrypted-media; picture-in-picture"
                    className="h-full w-full border-0"
                  />
                ) : activeMediaSrc ? (
                  <>
                    <video
                      ref={previewVideoRef}
                      src={activeMediaSrc}
                      poster={def.localVideoPoster}
                      preload="auto"
                      playsInline
                      onLoadedMetadata={(e) => {
                        const dur = e.currentTarget.duration;
                        if (Number.isFinite(dur) && dur > 0) {
                          setPreviewDuration(dur);
                        }
                      }}
                      onEnded={() => setPreviewPlaying(false)}
                      onError={() => {
                        setPreviewPlaying(false);
                        setPreviewError(
                          'Không phát được video này. Vui lòng kiểm tra đường dẫn hoặc chọn tệp .mp4 (H.264) / .webm.'
                        );
                      }}
                      className={`h-full w-full ${
                        def.videoFit === 'cover' ? 'object-cover' : 'object-contain'
                      }`}
                    />
                    <button
                      type="button"
                      data-testid="video-preview-toggle-btn"
                      onClick={handleTogglePreviewPlay}
                      className="absolute bottom-3 left-3 inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#C8963E]/60 bg-[#1F1A17]/85 px-3.5 text-xs font-bold text-[#F6EEDC] hover:bg-[#1F1A17]"
                    >
                      {previewPlaying ? (
                        <>
                          <Pause className="h-4 w-4" />
                          <span>Dừng</span>
                        </>
                      ) : (
                        <>
                          <Play className="h-4 w-4" />
                          <span>Phát xem trước</span>
                        </>
                      )}
                    </button>
                  </>
                ) : isLocalActive && localVideoState.loading ? (
                  <div className="flex h-full w-full items-center justify-center text-xs font-semibold text-[#F6EEDC]/75">
                    Đang tải xem trước từ máy này…
                  </div>
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-2 px-4 text-center text-xs text-[#F6EEDC]/80">
                    {def.localVideoPoster && (
                      <img
                        src={def.localVideoPoster}
                        alt="Khung hình đầu video"
                        className={`absolute inset-0 h-full w-full opacity-45 ${
                          def.videoFit === 'cover' ? 'object-cover' : 'object-contain'
                        }`}
                      />
                    )}
                    <span className="relative z-10 rounded-lg bg-[#1F1A17]/85 px-3 py-1.5 font-semibold">
                      Video chỉ có trên máy/trình duyệt đã tải lên.
                    </span>
                  </div>
                )}
              </div>

              {previewError && (
                <div className="flex items-start gap-2 rounded-xl border border-[#B3261E]/40 bg-[#B3261E]/10 px-3 py-2 text-xs font-semibold text-[#B3261E]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{previewError}</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

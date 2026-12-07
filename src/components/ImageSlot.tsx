import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { compressImageToSharedJpeg } from '../services/imageStorage';
import { surveyStore } from '../services/surveyStore';
import type {
  ImageAssetRecord,
  ImageMediaKind,
  ImageTransform,
  SharedAssetSlotId
} from '../types/survey';
import { DEFAULT_IMAGE_TRANSFORM, sanitizeImageTransform } from '../utils/slideOverrides';

export interface BookPhotoFrameProps {
  slotId?: SharedAssetSlotId;
  asset?: ImageAssetRecord;
  altFallback: string;
  hint?: string;
  frameLabel?: string;
  mediaKind?: ImageMediaKind;
  badgeText?: string;
  badgeTone?: 'jade' | 'crimson' | 'gold';
  variant?: 'book' | 'clean';
  tiltDeg?: number;
  className?: string;
  editMode?: boolean;
  selected?: boolean;
  compact?: boolean;
  captionDark?: boolean;
  hideCaptionBar?: boolean;
  circleAvatar?: boolean;
  fallbackInitial?: string;
  emptySurfaceVariant?: 'default' | 'card-cream';
  confirmBeforeDelete?: boolean;
  frameBorderClassName?: string;
  frameRadiusClassName?: string;
  frameShadowClassName?: string;
  bgMode?: boolean;
  bgOpacity?: number;
  bgBrightness?: number;
  bgBlurPx?: number;
  frameOpacity?: number;
  frameBrightness?: number;
  onSelectSlot?: (slotId: SharedAssetSlotId) => void;
  onSaveAssetOverride?: (
    slotId: SharedAssetSlotId,
    dataUrl: string,
    caption: string,
    transform?: ImageTransform
  ) => Promise<void> | void;
  onUpdateCaptionOverride?: (
    slotId: SharedAssetSlotId,
    caption: string
  ) => Promise<void> | void;
  onUpdateTransformOverride?: (
    slotId: SharedAssetSlotId,
    transform: ImageTransform
  ) => Promise<void> | void;
  onDeleteAssetOverride?: (slotId: SharedAssetSlotId) => Promise<void> | void;
}

function getRadiusClass(radius: ImageTransform['radius']): string {
  if (radius === 'none') return 'rounded-none';
  if (radius === 'full') return 'rounded-full';
  return 'rounded-lg';
}

/**
 * Renders an uploaded shared photo styled as a pasted literary-journal photograph.
 * Returns null when no image is present in read-only/projector mode so empty frames NEVER appear on projector screens.
 */
export const BookPhotoFrame: React.FC<BookPhotoFrameProps> = ({
  slotId,
  asset,
  altFallback,
  hint,
  frameLabel,
  mediaKind = 'minh-hoa',
  badgeText,
  badgeTone = 'jade',
  variant = 'book',
  tiltDeg = 1.5,
  className = '',
  editMode = false,
  selected = false,
  compact = false,
  captionDark = false,
  hideCaptionBar = false,
  circleAvatar = false,
  fallbackInitial = '',
  emptySurfaceVariant = 'default',
  confirmBeforeDelete = false,
  frameBorderClassName,
  frameRadiusClassName,
  frameShadowClassName,
  bgMode = false,
  bgOpacity = 26,
  bgBrightness = 92,
  bgBlurPx = 8,
  frameOpacity = 100,
  frameBrightness = 100,
  onSelectSlot,
  onSaveAssetOverride,
  onUpdateCaptionOverride,
  onUpdateTransformOverride,
  onDeleteAssetOverride
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const panStartRef = useRef<{
    clientX: number;
    clientY: number;
    startOffsetX: number;
    startOffsetY: number;
  } | null>(null);
  const captionTimerRef = useRef<number | null>(null);

  const [isDragOver, setIsDragOver] = useState(false);
  const [confirmDeletePending, setConfirmDeletePending] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<{ pct: number; label: string } | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [localTransform, setLocalTransform] = useState<ImageTransform>(() =>
    sanitizeImageTransform(asset?.transform)
  );
  const [captionDraft, setCaptionDraft] = useState<string>(asset?.caption ?? '');

  useEffect(() => {
    if (!selected) {
      setConfirmDeletePending(false);
    }
  }, [selected, slotId]);

  useEffect(() => {
    setLocalTransform(sanitizeImageTransform(asset?.transform));
  }, [asset?.transform]);

  useEffect(() => {
    setCaptionDraft(asset?.caption ?? '');
  }, [asset?.caption]);

  useEffect(() => {
    return () => {
      if (captionTimerRef.current !== null) {
        window.clearTimeout(captionTimerRef.current);
      }
    };
  }, []);

  const persistAsset = useCallback(
    async (
      id: SharedAssetSlotId,
      dataUrl: string,
      caption: string,
      transform?: ImageTransform
    ) => {
      if (onSaveAssetOverride) {
        await onSaveAssetOverride(id, dataUrl, caption, transform);
      } else {
        await surveyStore.saveAsset(id, dataUrl, caption, transform);
      }
    },
    [onSaveAssetOverride]
  );

  const persistCaption = useCallback(
    async (id: SharedAssetSlotId, caption: string) => {
      if (onUpdateCaptionOverride) {
        await onUpdateCaptionOverride(id, caption);
      } else {
        await surveyStore.updateAssetCaption(id, caption);
      }
    },
    [onUpdateCaptionOverride]
  );

  const persistTransform = useCallback(
    async (id: SharedAssetSlotId, nextTransform: ImageTransform) => {
      if (onUpdateTransformOverride) {
        await onUpdateTransformOverride(id, nextTransform);
      } else {
        await surveyStore.updateAssetTransform(id, nextTransform);
      }
    },
    [onUpdateTransformOverride]
  );

  const persistDelete = useCallback(
    async (id: SharedAssetSlotId) => {
      if (onDeleteAssetOverride) {
        await onDeleteAssetOverride(id);
      } else {
        await surveyStore.deleteAsset(id);
      }
    },
    [onDeleteAssetOverride]
  );

  const processFile = useCallback(
    async (file: File) => {
      if (!slotId) return;
      setUploadError(null);
      setUploadProgress({ pct: 10, label: 'Đang chuẩn bị…' });
      try {
        const compressed = await compressImageToSharedJpeg(file, {
          maxLongEdge: 1600,
          initialQuality: 0.82,
          onProgress: (pct, label) => setUploadProgress({ pct, label })
        });
        await persistAsset(
          slotId,
          compressed,
          asset?.caption ?? '',
          asset?.transform ?? DEFAULT_IMAGE_TRANSFORM
        );
        onSelectSlot?.(slotId);
      } catch (err) {
        setUploadError(err instanceof Error ? err.message : 'Không thể tải ảnh.');
      } finally {
        setUploadProgress(null);
      }
    },
    [slotId, asset?.caption, asset?.transform, persistAsset, onSelectSlot]
  );

  // Support Ctrl+V image paste globally while this slot is selected in Edit mode
  useEffect(() => {
    if (!editMode || !selected || !slotId) return;
    const onWindowPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)
      ) {
        return;
      }
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile();
          if (file) {
            e.preventDefault();
            void processFile(file);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', onWindowPaste);
    return () => window.removeEventListener('paste', onWindowPaste);
  }, [editMode, selected, slotId, processFile]);

  const commitTransform = useCallback(
    (next: ImageTransform) => {
      const clean = sanitizeImageTransform(next);
      setLocalTransform(clean);
      if (slotId && asset?.dataUrl) {
        void persistTransform(slotId, clean);
      }
    },
    [slotId, asset?.dataUrl, persistTransform]
  );

  const handleDrop = (e: React.DragEvent) => {
    if (!editMode) return;
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void processFile(file);
    }
  };

  // CRITICAL: Never render empty frames on Projector or outside Edit Mode (except circular member avatars showing initials)
  if (!asset?.dataUrl && !editMode && !circleAvatar) {
    return null;
  }

  const transform = editMode ? localTransform : sanitizeImageTransform(asset?.transform);
  const isClean = variant === 'clean';
  const radiusClass = circleAvatar
    ? 'rounded-full'
    : isClean
      ? transform.radius === 'full'
        ? 'rounded-full'
        : 'rounded-none'
      : getRadiusClass(transform.radius);
  const outerRadiusClass = frameRadiusClassName
    ? frameRadiusClassName
    : circleAvatar
      ? 'rounded-full'
      : transform.radius === 'full'
        ? 'rounded-full'
        : transform.radius === 'none'
          ? 'rounded-none'
          : 'rounded-[24px]';
  const resolvedTilt = isClean ? 0 : tiltDeg;
  const resolvedBadgeLabel =
    badgeText ?? (mediaKind === 'minh-chung' ? 'Minh chứng' : undefined);
  const badgeToneClass =
    badgeTone === 'crimson'
      ? 'bg-[#B3261E]/92 text-[#F6EEDC]'
      : badgeTone === 'gold'
        ? 'bg-[#855814]/92 text-[#F6EEDC]'
        : 'bg-[#2F6F6B]/92 text-[#F6EEDC]';

  // Full-bleed blurred backdrop mode (Mẫu 1: Ảnh nền mờ)
  if (bgMode) {
    if (!asset?.dataUrl) {
      if (!editMode) return null;
      return (
        <div
          data-testid={slotId ? `image-slot-${slotId}` : undefined}
          onPointerDown={(e) => {
            e.stopPropagation();
            if (slotId) onSelectSlot?.(slotId);
          }}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={handleDrop}
          className={`pointer-events-auto relative flex items-center gap-3 rounded-2xl border-2 border-dashed px-4 py-2.5 shadow-md backdrop-blur-xs transition-colors ${
            isDragOver
              ? 'border-[#2F6F6B] bg-[#2F6F6B]/15'
              : selected
                ? 'border-[#B3261E] bg-[#FBF8F1]'
                : 'border-[#C8963E] bg-[#FBF8F1]/90 hover:border-[#2F6F6B]'
          } ${className}`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void processFile(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (slotId) onSelectSlot?.(slotId);
              fileInputRef.current?.click();
            }}
            className="inline-flex h-[44px] items-center gap-2 rounded-xl bg-[#2F6F6B] px-3.5 text-[20px] font-bold text-white hover:bg-[#245956]"
          >
            <ImagePlus className="h-5 w-5" />
            <span>{uploadProgress ? `${uploadProgress.pct}%` : '＋ Ảnh nền mờ'}</span>
          </button>
          <span className="text-[18px] font-medium text-[#1F1A17]/70">
            Kéo ảnh vào hoặc bấm chọn
          </span>
        </div>
      );
    }

    return (
      <div
        className={`pointer-events-none absolute inset-0 overflow-hidden ${className}`}
        aria-hidden="true"
      >
        <img
          src={asset.dataUrl}
          alt={asset.caption || altFallback}
          referrerPolicy="no-referrer"
          draggable={false}
          className="h-full w-full object-cover select-none"
          style={{
            opacity: bgOpacity / 100,
            filter: `blur(${bgBlurPx}px) brightness(${bgBrightness}%)`,
            transform: `translate(${transform.offsetX * 0.4}%, ${transform.offsetY * 0.4}%) scale(${Math.max(1.06, transform.zoom)}) rotate(${transform.rotateDeg}deg)`
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            background: captionDark
              ? 'radial-gradient(circle at 45% 45%, rgba(31,26,23,0.45) 0%, rgba(31,26,23,0.82) 100%)'
              : 'radial-gradient(circle at 45% 45%, rgba(246,238,220,0.42) 0%, rgba(246,238,220,0.86) 100%)'
          }}
        />
      </div>
    );
  }

  if (circleAvatar && !asset?.dataUrl) {
    return (
      <div
        data-testid={slotId ? `image-slot-${slotId}` : undefined}
        onPointerDown={(e) => {
          if (!editMode) return;
          e.stopPropagation();
          if (slotId) onSelectSlot?.(slotId);
        }}
        onDragOver={(e) => {
          if (!editMode) return;
          e.preventDefault();
          e.stopPropagation();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={handleDrop}
        onClick={(e) => {
          if (!editMode) return;
          e.stopPropagation();
          if (slotId) onSelectSlot?.(slotId);
          if (!uploadProgress) fileInputRef.current?.click();
        }}
        style={{
          background:
            'radial-gradient(circle at 32% 28%, #FFFBF2 0%, #F1DFB9 56%, #DEC186 100%)'
        }}
        className={`group relative flex h-full w-full items-center justify-center overflow-hidden rounded-full border-2 shadow-inner transition-all select-none ${
          editMode ? 'cursor-pointer' : ''
        } ${
          editMode && isDragOver
            ? 'border-[#2F6F6B] ring-4 ring-[#2F6F6B]/30'
            : editMode && selected
              ? 'border-[#B3261E] ring-4 ring-[#B3261E]/35'
              : 'border-[#C8963E]/85'
        } ${className}`}
      >
        {editMode && (
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void processFile(f);
              e.target.value = '';
            }}
          />
        )}

        <span
          aria-hidden="true"
          className="font-display text-[58px] leading-none font-extrabold text-[#855814]"
        >
          {fallbackInitial || 'T'}
        </span>

        {editMode && (
          <div
            className={`absolute inset-0 flex flex-col items-center justify-center rounded-full bg-[#1F1A17]/65 text-white transition-opacity ${
              uploadProgress || isDragOver || selected
                ? 'opacity-100'
                : 'opacity-0 group-hover:opacity-100'
            }`}
          >
            {uploadProgress ? (
              <span className="px-2 text-center text-[18px] font-bold">
                {uploadProgress.pct}%
              </span>
            ) : (
              <>
                <ImagePlus className="h-6 w-6" />
                <span className="mt-1 text-[16px] font-bold">Tải ảnh</span>
              </>
            )}
          </div>
        )}

        {uploadError && editMode && (
          <span className="absolute right-1 bottom-2 left-1 rounded bg-[#B3261E] px-1.5 py-0.5 text-center text-[13px] font-bold text-white">
            {uploadError}
          </span>
        )}
      </div>
    );
  }

  if (!asset?.dataUrl && editMode) {
    if (emptySurfaceVariant === 'card-cream') {
      return (
        <div
          data-testid={slotId ? `image-slot-${slotId}` : undefined}
          role="button"
          tabIndex={0}
          aria-label={hint ? `Thêm ảnh: ${hint}` : 'Thêm ảnh minh họa'}
          onPointerDown={(e) => {
            e.stopPropagation();
            if (slotId) onSelectSlot?.(slotId);
          }}
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={handleDrop}
          onClick={(e) => {
            e.stopPropagation();
            if (slotId) onSelectSlot?.(slotId);
            if (!uploadProgress) fileInputRef.current?.click();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              e.stopPropagation();
              if (slotId) onSelectSlot?.(slotId);
              if (!uploadProgress) fileInputRef.current?.click();
            }
          }}
          className={`group relative flex cursor-pointer flex-col items-center justify-center border bg-[#F1E7D2] px-3 py-2 text-center transition-all select-none ${outerRadiusClass} ${
            frameShadowClassName ?? 'shadow-[0_6px_16px_rgba(31,26,23,0.08)]'
          } ${
            isDragOver
              ? 'border-[#2F6F6B] bg-[#2F6F6B]/15 ring-3 ring-[#2F6F6B]/40'
              : selected
                ? 'border-[#B3261E] ring-3 ring-[#B3261E]/35'
                : `${frameBorderClassName ?? 'border-[#C8963E]/75'} hover:brightness-[0.98]`
          } ${className}`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void processFile(f);
              e.target.value = '';
            }}
          />

          {uploadProgress ? (
            <div className="w-full max-w-[180px] space-y-1.5">
              <div className="text-[16px] font-bold text-[#2F6F6B]">
                {uploadProgress.label} ({uploadProgress.pct}%)
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[#E3D3B4]">
                <div
                  className="h-full bg-[#2F6F6B] transition-all"
                  style={{ width: `${uploadProgress.pct}%` }}
                />
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center gap-1.5">
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#C8963E]/16 text-[#B6812D] transition-transform group-hover:scale-105">
                <ImagePlus className="h-6 w-6" strokeWidth={2} />
              </span>
              <span className="text-[20px] leading-tight font-bold text-[#855814]">
                Thêm ảnh
              </span>
            </div>
          )}

          {uploadError && (
            <p className="mt-1.5 rounded bg-[#B3261E] px-2 py-0.5 text-[14px] font-bold text-white">
              {uploadError}
            </p>
          )}
        </div>
      );
    }

    return (
      <div
        data-testid={slotId ? `image-slot-${slotId}` : undefined}
        onPointerDown={(e) => {
          e.stopPropagation();
          if (slotId) onSelectSlot?.(slotId);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={handleDrop}
        onClick={(e) => {
          e.stopPropagation();
          if (slotId) onSelectSlot?.(slotId);
        }}
        className={`relative flex flex-col items-center justify-center border-2 border-dashed transition-colors ${outerRadiusClass} ${
          isDragOver
            ? 'border-[#2F6F6B] bg-[#2F6F6B]/15'
            : selected
              ? 'border-[#B3261E] bg-[#FBF8F1]'
              : 'border-[#C8963E]/85 bg-[#FBF8F1]/90 hover:border-[#2F6F6B]'
        } ${compact ? 'px-3 py-2 text-center' : 'p-6 text-center'} ${className}`}
        style={resolvedTilt !== 0 ? { transform: `rotate(${resolvedTilt}deg)` } : undefined}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void processFile(f);
            e.target.value = '';
          }}
        />

        {frameLabel && (
          <span className="mb-1.5 rounded-md bg-[#EDE2C8] px-2.5 py-0.5 text-[16px] font-bold text-[#7C2D12]">
            {frameLabel}
          </span>
        )}

        {uploadProgress ? (
          <div className="w-full max-w-[300px] space-y-2">
            <div className={`font-bold text-[#2F6F6B] ${compact ? 'text-[18px]' : 'text-[22px]'}`}>
              {uploadProgress.label} ({uploadProgress.pct}%)
            </div>
            <div className="h-3 w-full overflow-hidden rounded-full bg-[#EDE2C8]">
              <div
                className="h-full bg-[#2F6F6B] transition-all"
                style={{ width: `${uploadProgress.pct}%` }}
              />
            </div>
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (slotId) onSelectSlot?.(slotId);
                fileInputRef.current?.click();
              }}
              className={`inline-flex items-center gap-2 rounded-xl bg-[#2F6F6B] font-bold text-white shadow-sm hover:bg-[#245956] ${
                compact ? 'px-3.5 py-2 text-[19px]' : 'px-5 py-3 text-[24px]'
              }`}
            >
              <ImagePlus className={compact ? 'h-5 w-5' : 'h-6 w-6'} />
              <span>＋ Thêm ảnh</span>
            </button>
            {!compact && (
              <p className="mt-2.5 text-[19px] font-medium text-[#1F1A17]/70">
                Kéo thả ảnh, bấm chọn tệp hoặc Ctrl+V để dán
              </p>
            )}
            {hint && !compact && (
              <p className="mt-1 text-[18px] italic text-[#9A6E24]">Gợi ý: {hint}</p>
            )}
          </>
        )}

        {uploadError && (
          <p className="mt-2 rounded-lg bg-[#B3261E] px-3 py-1 text-[18px] font-bold text-white">
            {uploadError}
          </p>
        )}
      </div>
    );
  }

  return (
    <figure
      data-testid={slotId ? `image-slot-${slotId}` : undefined}
      onPointerDown={(e) => {
        if (!editMode) return;
        e.stopPropagation();
        if (slotId) onSelectSlot?.(slotId);
      }}
      onClick={(e) => {
        if (!editMode) return;
        e.stopPropagation();
        if (slotId) onSelectSlot?.(slotId);
      }}
      onDragOver={(e) => {
        if (!editMode) return;
        e.preventDefault();
        e.stopPropagation();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={handleDrop}
      className={`relative flex flex-col overflow-hidden ${outerRadiusClass} ${
        frameBorderClassName
          ? `border ${frameBorderClassName} bg-[#FBF8F1] ${frameShadowClassName ?? 'shadow-[0_6px_18px_rgba(31,26,23,0.10)]'}`
          : circleAvatar
            ? 'border-2 border-[#C8963E] bg-[#FBF8F1] shadow-[0_8px_20px_rgba(31,26,23,0.14)]'
            : isClean
              ? `border border-[#C8963E] bg-[#FBF8F1] ${frameShadowClassName ?? 'shadow-[0_12px_30px_rgba(31,26,23,0.12)]'}`
              : 'border-[6px] border-[#FBF8F1] bg-[#FBF8F1] shadow-[0_14px_34px_rgba(31,26,23,0.16)] ring-1 ring-[#C8963E]/65'
      } ${
        editMode && selected
          ? 'z-40 ring-4 ring-[#B3261E]'
          : editMode && isDragOver
            ? 'z-40 ring-4 ring-[#2F6F6B]'
            : ''
      } ${className}`}
      style={
        editMode && selected
          ? undefined
          : resolvedTilt !== 0
            ? { transform: `rotate(${resolvedTilt}deg)` }
            : undefined
      }
    >
      {editMode && (
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void processFile(f);
            e.target.value = '';
          }}
        />
      )}

      {/* Compact quick actions when selected in Edit mode */}
      {editMode && selected && slotId && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          data-testid={`image-toolbar-${slotId}`}
          className={`absolute z-50 flex items-center gap-1 rounded-xl border border-[#C8963E] bg-[#1F1A17]/92 text-[#F6EEDC] shadow-lg ${
            circleAvatar
              ? 'bottom-1.5 left-1/2 -translate-x-1/2 px-1.5 py-0.5'
              : 'top-2 right-2 gap-1.5 px-2 py-1'
          }`}
        >
          <button
            type="button"
            title="Thay ảnh khác"
            onClick={() => {
              setConfirmDeletePending(false);
              fileInputRef.current?.click();
            }}
            className={`flex items-center gap-1 rounded-lg bg-[#2F6F6B] font-bold text-white hover:bg-[#245956] ${
              circleAvatar ? 'h-[32px] px-2 text-[14px]' : 'h-[36px] px-2.5 text-[15px]'
            }`}
          >
            <ImagePlus className="h-3.5 w-3.5" />
            {!circleAvatar && !confirmDeletePending && <span>Thay ảnh</span>}
          </button>

          {confirmBeforeDelete && confirmDeletePending ? (
            <div className="flex items-center gap-1 rounded-lg bg-[#B3261E]/20 p-0.5">
              <button
                type="button"
                data-testid={`confirm-delete-${slotId}`}
                onClick={() => {
                  setConfirmDeletePending(false);
                  void persistDelete(slotId);
                }}
                className="h-[32px] rounded-md bg-[#B3261E] px-2 text-[14px] font-bold text-white hover:bg-[#961f18]"
              >
                Xóa
              </button>
              <button
                type="button"
                onClick={() => setConfirmDeletePending(false)}
                className="h-[32px] rounded-md bg-white/15 px-2 text-[14px] font-semibold text-[#F6EEDC] hover:bg-white/25"
              >
                Hủy
              </button>
            </div>
          ) : (
            <button
              type="button"
              title="Xóa ảnh khỏi khung"
              onClick={() => {
                if (confirmBeforeDelete) {
                  setConfirmDeletePending(true);
                } else {
                  void persistDelete(slotId);
                }
              }}
              className={`flex items-center justify-center rounded-lg bg-[#B3261E] text-white hover:bg-[#961f18] ${
                circleAvatar ? 'h-[32px] w-[32px]' : 'h-[36px] min-w-[36px] px-2'
              }`}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {/* Image Viewport */}
      <div
        className={`relative min-h-0 flex-1 w-full overflow-hidden ${radiusClass} ${
          editMode ? 'cursor-grab active:cursor-grabbing' : ''
        }`}
        onPointerDown={(e) => {
          if (!editMode) return;
          e.stopPropagation();
          if (slotId) onSelectSlot?.(slotId);
          panStartRef.current = {
            clientX: e.clientX,
            clientY: e.clientY,
            startOffsetX: localTransform.offsetX,
            startOffsetY: localTransform.offsetY
          };
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!editMode || !panStartRef.current) return;
          const dx = e.clientX - panStartRef.current.clientX;
          const dy = e.clientY - panStartRef.current.clientY;
          const nextX = Math.max(-50, Math.min(50, Math.round(panStartRef.current.startOffsetX + dx * 0.25)));
          const nextY = Math.max(-50, Math.min(50, Math.round(panStartRef.current.startOffsetY + dy * 0.25)));
          setLocalTransform((prev) => ({ ...prev, offsetX: nextX, offsetY: nextY }));
        }}
        onPointerUp={(e) => {
          if (!editMode || !panStartRef.current) return;
          panStartRef.current = null;
          try {
            (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
          } catch {
            // ignore
          }
          commitTransform(localTransform);
        }}
      >
        <img
          src={asset!.dataUrl}
          alt={asset!.caption || altFallback}
          referrerPolicy="no-referrer"
          draggable={false}
          className={`h-full w-full select-none ${transform.fit === 'contain' ? 'object-contain' : 'object-cover'}`}
          style={{
            opacity: Math.max(0, Math.min(1, frameOpacity / 100)),
            filter: frameBrightness !== 100 ? `brightness(${frameBrightness}%)` : undefined,
            transform: `translate(${transform.offsetX}%, ${transform.offsetY}%) scale(${transform.zoom}) rotate(${transform.rotateDeg}deg)`,
            transformOrigin: 'center center'
          }}
        />

        {resolvedBadgeLabel && !editMode && (
          <span
            className={`pointer-events-none absolute top-3 left-3 rounded-lg px-3 py-1 text-[22px] font-extrabold shadow-xs ${badgeToneClass}`}
          >
            {resolvedBadgeLabel}
          </span>
        )}

        {uploadProgress && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#1F1A17]/75 px-4 text-center text-[#F6EEDC]">
            <span className="text-[22px] font-bold">
              {uploadProgress.label} ({uploadProgress.pct}%)
            </span>
          </div>
        )}
      </div>

      {/* Caption bar */}
      {!hideCaptionBar &&
        (editMode && slotId ? (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="mt-1.5 shrink-0"
          >
            <input
              type="text"
              value={captionDraft}
              maxLength={300}
              placeholder="Nguồn ảnh / Chú thích…"
              aria-label="Nguồn ảnh và chú thích"
              onChange={(e) => {
                const val = e.target.value;
                setCaptionDraft(val);
                if (captionTimerRef.current !== null) {
                  window.clearTimeout(captionTimerRef.current);
                }
                captionTimerRef.current = window.setTimeout(() => {
                  void persistCaption(slotId, val);
                }, 700);
              }}
              onBlur={() => {
                if (captionTimerRef.current !== null) {
                  window.clearTimeout(captionTimerRef.current);
                  captionTimerRef.current = null;
                }
                void persistCaption(slotId, captionDraft);
              }}
              className="w-full rounded-lg border border-[#C8963E] bg-white px-2.5 py-1 text-right text-[18px] italic text-[#1F1A17] focus:border-[#B3261E] focus:outline-none"
            />
            {uploadError && (
              <p className="mt-1 rounded bg-[#B3261E] px-2 py-0.5 text-[16px] font-bold text-white">
                {uploadError}
              </p>
            )}
          </div>
        ) : (
          asset!.caption.trim() && (
            <figcaption
              className={`shrink-0 leading-snug italic ${
                isClean
                  ? 'border-t border-[#C8963E]/30 bg-[#FBF8F1]/96 px-4 py-1.5 text-right text-[22px] text-[#1F1A17]/88'
                  : `mt-2 px-2 text-right text-[24px] ${
                      captionDark ? 'text-[#F6EEDC]/90' : 'text-[#1F1A17]/85'
                    }`
              }`}
            >
              {asset!.caption.trim()}
            </figcaption>
          )
        ))}
    </figure>
  );
};

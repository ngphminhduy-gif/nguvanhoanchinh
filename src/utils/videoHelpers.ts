export const MAX_LOCAL_VIDEO_BYTES = 300 * 1024 * 1024;
export const WARN_LOCAL_VIDEO_BYTES = 100 * 1024 * 1024;

export type ParsedVideoSource =
  | { kind: 'none' }
  | { kind: 'url'; src: string; isRelative: boolean }
  | { kind: 'youtube'; youtubeId: string; originalUrl: string; posterUrl: string };

export function extractYouTubeId(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
    let candidate: string | null = null;
    if (host === 'youtu.be') {
      candidate = parsed.pathname.split('/').filter(Boolean)[0] ?? null;
    } else if (
      host === 'youtube.com' ||
      host === 'm.youtube.com' ||
      host === 'music.youtube.com' ||
      host === 'youtube-nocookie.com'
    ) {
      if (parsed.pathname === '/watch') {
        candidate = parsed.searchParams.get('v');
      } else {
        const parts = parsed.pathname.split('/').filter(Boolean);
        if (
          parts.length >= 2 &&
          (parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live' || parts[0] === 'v')
        ) {
          candidate = parts[1];
        }
      }
    }
    if (candidate && /^[a-zA-Z0-9_-]{11}$/.test(candidate)) {
      return candidate;
    }
    return null;
  } catch {
    return null;
  }
}

export function buildYouTubeEmbedUrl(youtubeId: string, interactiveControls = false): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? `&origin=${encodeURIComponent(window.location.origin)}`
      : '';
  return (
    `https://www.youtube-nocookie.com/embed/${youtubeId}` +
    `?enablejsapi=1&rel=0&modestbranding=1&iv_load_policy=3&playsinline=1` +
    `&controls=${interactiveControls ? '1' : '0'}` +
    `&disablekb=${interactiveControls ? '0' : '1'}` +
    `&fs=${interactiveControls ? '1' : '0'}` +
    origin
  );
}

export function parseVideoSource(rawUrl?: string | null): ParsedVideoSource {
  const trimmed = (rawUrl ?? '').trim();
  if (!trimmed) return { kind: 'none' };

  const ytId = extractYouTubeId(trimmed);
  if (ytId) {
    return {
      kind: 'youtube',
      youtubeId: ytId,
      originalUrl: trimmed,
      posterUrl: `https://i.ytimg.com/vi/${ytId}/hqdefault.jpg`
    };
  }

  if (
    trimmed.startsWith('https://') ||
    trimmed.startsWith('http://') ||
    (trimmed.startsWith('/') && !trimmed.startsWith('//'))
  ) {
    return {
      kind: 'url',
      src: trimmed,
      isRelative: trimmed.startsWith('/')
    };
  }

  return { kind: 'none' };
}

export function validateVideoUrlInput(raw: string): {
  valid: boolean;
  normalized: string;
  kind: 'none' | 'url' | 'youtube';
  error?: string;
} {
  const trimmed = raw
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/[<>"'`]/g, '')
    .trim();
  if (!trimmed) {
    return { valid: true, normalized: '', kind: 'none' };
  }
  const ytId = extractYouTubeId(trimmed);
  if (ytId) {
    return {
      valid: true,
      normalized: `https://www.youtube.com/watch?v=${ytId}`,
      kind: 'youtube'
    };
  }
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return { valid: true, normalized: trimmed, kind: 'url' };
  }
  if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
    try {
      const u = new URL(trimmed);
      if (u.hostname.includes('youtube.com') || u.hostname.includes('youtu.be')) {
        return {
          valid: false,
          normalized: '',
          kind: 'none',
          error: 'Link YouTube chưa hợp lệ (ví dụ: https://youtu.be/... hoặc https://www.youtube.com/watch?v=...).'
        };
      }
      return { valid: true, normalized: trimmed, kind: 'url' };
    } catch {
      return { valid: false, normalized: '', kind: 'none', error: 'Đường dẫn URL không hợp lệ.' };
    }
  }
  return {
    valid: false,
    normalized: '',
    kind: 'none',
    error: 'Chỉ hỗ trợ link https://..., đường dẫn trong dự án (/assets/...) hoặc link YouTube.'
  };
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  const kb = Math.max(1, Math.round(bytes / 1024));
  return `${kb} KB`;
}

export function formatVideoClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const safe = Math.floor(seconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function validateLocalVideoFile(file: Pick<File, 'name' | 'type' | 'size'>): {
  ok: boolean;
  error?: string;
  warning?: string;
} {
  const mime = (file.type || '').toLowerCase();
  const extOk = /\.(mp4|webm)$/i.test(file.name || '');
  const mimeOk = mime === 'video/mp4' || mime === 'video/webm' || (mime === '' && extOk);
  if (!mimeOk && !extOk) {
    return {
      ok: false,
      error: 'Định dạng không hỗ trợ. Vui lòng chọn tệp .mp4 (H.264) hoặc .webm.'
    };
  }
  if (file.size > MAX_LOCAL_VIDEO_BYTES) {
    return {
      ok: false,
      error: 'Tệp video vượt quá giới hạn tối đa 300MB.'
    };
  }
  if (file.size > WARN_LOCAL_VIDEO_BYTES) {
    return {
      ok: true,
      warning: 'Cảnh báo: Tệp lớn hơn 100MB có thể tải chậm hoặc tốn bộ nhớ khi trình chiếu.'
    };
  }
  return { ok: true };
}

export async function probeVideoFileAndPoster(file: File): Promise<{
  durationSec: number;
  posterDataUrl?: string;
}> {
  const objUrl = URL.createObjectURL(file);
  try {
    return await new Promise<{ durationSec: number; posterDataUrl?: string }>((resolve, reject) => {
      const video = document.createElement('video');
      video.preload = 'auto';
      video.muted = true;
      video.playsInline = true;

      let settled = false;
      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('Hết thời gian đọc tệp video. Định dạng hoặc codec có thể không phát được trên trình duyệt này.'));
        }
      }, 15000);

      const finishWithPoster = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        const durationSec = Number.isFinite(video.duration) ? Math.max(0, video.duration) : 0;
        if (video.videoWidth === 0 || video.videoHeight === 0) {
          reject(new Error('Định dạng hoặc codec video không phát được trên trình duyệt này (hãy dùng .mp4 H.264 hoặc .webm).'));
          return;
        }
        let posterDataUrl: string | undefined;
        try {
          const maxW = 480;
          const scale = Math.min(1, maxW / video.videoWidth);
          const w = Math.max(1, Math.round(video.videoWidth * scale));
          const h = Math.max(1, Math.round(video.videoHeight * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(video, 0, 0, w, h);
            const encoded = canvas.toDataURL('image/jpeg', 0.72);
            if (encoded.length <= 100_000) {
              posterDataUrl = encoded;
            }
          }
        } catch {
          // non-fatal if canvas capture fails
        }
        resolve({ durationSec, posterDataUrl });
      };

      video.onerror = () => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timer);
        reject(new Error('Định dạng hoặc codec video không phát được trên trình duyệt này (khuyên dùng .mp4 H.264 hoặc .webm).'));
      };

      video.onloadeddata = () => {
        if (video.readyState >= 2) {
          if (video.currentTime < 0.05 && Number.isFinite(video.duration) && video.duration > 0.2) {
            try {
              video.currentTime = 0.05;
              return;
            } catch {
              finishWithPoster();
              return;
            }
          }
          finishWithPoster();
        }
      };

      video.onseeked = () => {
        finishWithPoster();
      };

      video.src = objUrl;
      video.load();
    });
  } finally {
    URL.revokeObjectURL(objUrl);
  }
}

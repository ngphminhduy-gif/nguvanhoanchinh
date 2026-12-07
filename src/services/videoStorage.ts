import { useEffect, useState } from 'react';
import type { VideoSlotKey } from '../types/survey';

const VIDEO_DB_NAME = 'nv12_presentation_video_v1';
const VIDEO_DB_VERSION = 1;
const VIDEO_STORE_NAME = 'opening_video';
const OPENING_VIDEO_KEY: VideoSlotKey = 'mo-dau';
const VIDEO_CHANNEL_NAME = 'nv12_local_opening_video_channel_v1';

export type { VideoSlotKey };

export interface LocalVideoRecord {
  id: VideoSlotKey;
  blob: Blob;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  durationSec: number;
  posterDataUrl?: string;
  updatedAt: number;
}

export type LocalOpeningVideoRecord = LocalVideoRecord;

function openVideoDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB không khả dụng trên trình duyệt này.'));
      return;
    }
    const req = indexedDB.open(VIDEO_DB_NAME, VIDEO_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(VIDEO_STORE_NAME)) {
        db.createObjectStore(VIDEO_STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Không thể mở IndexedDB cho video.'));
  });
}

function broadcastVideoChange(key: VideoSlotKey): void {
  try {
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      const ch = new BroadcastChannel(VIDEO_CHANNEL_NAME);
      ch.postMessage({ type: 'video-updated', key, ts: Date.now() });
      ch.close();
    }
  } catch {
    // ignore
  }
}

export async function getLocalVideo(key: VideoSlotKey): Promise<LocalVideoRecord | null> {
  try {
    const db = await openVideoDatabase();
    return await new Promise<LocalVideoRecord | null>((resolve, reject) => {
      const tx = db.transaction(VIDEO_STORE_NAME, 'readonly');
      const store = tx.objectStore(VIDEO_STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        const res = req.result as LocalVideoRecord | undefined;
        resolve(res && res.blob instanceof Blob ? res : null);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function putLocalVideo(
  key: VideoSlotKey,
  record: Omit<LocalVideoRecord, 'id'>
): Promise<LocalVideoRecord> {
  const full: LocalVideoRecord = { ...record, id: key };
  const db = await openVideoDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(VIDEO_STORE_NAME, 'readwrite');
    const store = tx.objectStore(VIDEO_STORE_NAME);
    const req = store.put(full);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error ?? new Error('Không thể lưu video vào IndexedDB.'));
  });
  broadcastVideoChange(key);
  return full;
}

export async function deleteLocalVideo(key: VideoSlotKey): Promise<void> {
  try {
    const db = await openVideoDatabase();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(VIDEO_STORE_NAME, 'readwrite');
      const store = tx.objectStore(VIDEO_STORE_NAME);
      const req = store.delete(key);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // ignore
  }
  broadcastVideoChange(key);
}

export async function getLocalOpeningVideo(): Promise<LocalOpeningVideoRecord | null> {
  return getLocalVideo(OPENING_VIDEO_KEY);
}

export async function putLocalOpeningVideo(
  record: Omit<LocalOpeningVideoRecord, 'id'>
): Promise<LocalOpeningVideoRecord> {
  return putLocalVideo(OPENING_VIDEO_KEY, record);
}

export async function deleteLocalOpeningVideo(): Promise<void> {
  return deleteLocalVideo(OPENING_VIDEO_KEY);
}

export interface LocalOpeningVideoHookState {
  record: LocalVideoRecord | null;
  objectUrl: string | null;
  loading: boolean;
}

/**
 * Loads the IndexedDB Blob & creates an ObjectURL ONLY while `enabled` is true.
 * Automatically revokes the ObjectURL when `enabled` turns false or on unmount.
 */
export function useLocalVideo(
  key: VideoSlotKey,
  enabled: boolean
): LocalOpeningVideoHookState {
  const [state, setState] = useState<LocalOpeningVideoHookState>({
    record: null,
    objectUrl: null,
    loading: enabled
  });

  useEffect(() => {
    if (!enabled) {
      setState((prev) => {
        if (prev.objectUrl) {
          URL.revokeObjectURL(prev.objectUrl);
        }
        if (!prev.record && !prev.objectUrl && !prev.loading) return prev;
        return { record: null, objectUrl: null, loading: false };
      });
      return undefined;
    }

    let cancelled = false;
    let activeUrl: string | null = null;

    const load = async () => {
      setState((prev) => ({ ...prev, loading: true }));
      const rec = await getLocalVideo(key);
      if (cancelled) return;
      if (activeUrl) {
        URL.revokeObjectURL(activeUrl);
        activeUrl = null;
      }
      if (rec && rec.blob) {
        activeUrl = URL.createObjectURL(rec.blob);
      }
      setState({
        record: rec,
        objectUrl: activeUrl,
        loading: false
      });
    };

    void load();

    let channel: BroadcastChannel | null = null;
    try {
      if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
        channel = new BroadcastChannel(VIDEO_CHANNEL_NAME);
        channel.onmessage = (event) => {
          const msg = event.data as { key?: VideoSlotKey } | null;
          if (!cancelled && (!msg?.key || msg.key === key)) {
            void load();
          }
        };
      }
    } catch {
      // ignore
    }

    return () => {
      cancelled = true;
      channel?.close();
      if (activeUrl) {
        URL.revokeObjectURL(activeUrl);
        activeUrl = null;
      }
    };
  }, [key, enabled]);

  return state;
}

export function useLocalOpeningVideo(enabled: boolean): LocalOpeningVideoHookState {
  return useLocalVideo(OPENING_VIDEO_KEY, enabled);
}

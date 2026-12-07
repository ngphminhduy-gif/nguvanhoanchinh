import React, { useEffect, useRef, useState } from 'react';
import { Check, Download, FileDown, Loader2 } from 'lucide-react';
import { surveyStore, type SurveyStoreSnapshot } from '../services/surveyStore';
import { exportPresentationToPptx } from '../utils/pptxExport';
import type {
  ImageAssetRecord,
  LivePresentationState,
  PresentationOverrides,
  SharedAssetSlotId,
  SurveyResponseDoc
} from '../types/survey';

export interface ExportPptxButtonProps {
  live?: LivePresentationState;
  overrides?: PresentationOverrides;
  assets?: Partial<Record<SharedAssetSlotId, ImageAssetRecord>>;
  responses?: SurveyResponseDoc[];
  label?: string;
  variant?: 'toolbar' | 'drawer' | 'picker';
  className?: string;
  testId?: string;
}

export const ExportPptxButton: React.FC<ExportPptxButtonProps> = ({
  live,
  overrides,
  assets,
  responses,
  label = 'Xuất PPTX',
  variant = 'toolbar',
  className = '',
  testId = 'export-pptx-btn'
}) => {
  const [status, setStatus] = useState<'idle' | 'exporting' | 'done' | 'error'>('idle');
  const [progressLabel, setProgressLabel] = useState<string>('');
  const snapshotRef = useRef<SurveyStoreSnapshot | null>(null);
  const needsStoreSnapshot =
    live === undefined ||
    overrides === undefined ||
    assets === undefined ||
    responses === undefined;

  useEffect(() => {
    if (!needsStoreSnapshot) return undefined;
    const unsub = surveyStore.subscribe((snap) => {
      snapshotRef.current = snap;
    });
    return unsub;
  }, [needsStoreSnapshot]);

  const handleExport = async () => {
    if (status === 'exporting') return;
    setStatus('exporting');
    setProgressLabel('Đang tạo…');
    try {
      const snap = snapshotRef.current;
      const result = await exportPresentationToPptx({
        live: live ?? snap?.live,
        overrides: overrides ?? snap?.overrides,
        assets: assets ?? snap?.assets,
        responses: responses ?? snap?.responses,
        onProgress: (_pct, msg) => setProgressLabel(msg)
      });
      setStatus('done');
      setProgressLabel(`Đã tải ${result.slideCount} slide`);
      window.setTimeout(() => {
        setStatus((prev) => (prev === 'done' ? 'idle' : prev));
        setProgressLabel('');
      }, 2600);
    } catch {
      setStatus('error');
      setProgressLabel('Lỗi xuất PPTX');
      window.setTimeout(() => {
        setStatus((prev) => (prev === 'error' ? 'idle' : prev));
        setProgressLabel('');
      }, 2800);
    }
  };

  if (variant === 'picker') {
    return (
      <button
        type="button"
        data-testid={testId}
        disabled={status === 'exporting'}
        onClick={() => void handleExport()}
        className={`inline-flex min-h-[44px] items-center justify-center gap-2 rounded-2xl border border-[#C8963E]/65 bg-[#FBF8F1] px-5 py-2.5 text-sm font-bold text-[#1F1A17] shadow-xs transition-colors hover:border-[#2F6F6B] hover:bg-[#EDE2C8] disabled:opacity-60 ${className}`}
      >
        {status === 'exporting' ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin text-[#2F6F6B]" />
            <span>{progressLabel || 'Đang xuất tệp PowerPoint…'}</span>
          </>
        ) : status === 'done' ? (
          <>
            <Check className="h-4 w-4 text-[#2F6F6B]" />
            <span>{progressLabel || 'Đã tải về .pptx'}</span>
          </>
        ) : (
          <>
            <FileDown className="h-4 w-4 text-[#B3261E]" />
            <span>{status === 'error' ? progressLabel : label}</span>
          </>
        )}
      </button>
    );
  }

  if (variant === 'drawer') {
    return (
      <button
        type="button"
        data-testid={testId}
        disabled={status === 'exporting'}
        onClick={() => void handleExport()}
        className={`inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#2F6F6B] px-4 text-xs font-bold text-white transition-colors hover:bg-[#245956] disabled:opacity-60 ${className}`}
      >
        {status === 'exporting' ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            <span className="truncate">{progressLabel || 'Đang xuất PPTX…'}</span>
          </>
        ) : status === 'done' ? (
          <>
            <Check className="h-4 w-4" />
            <span>{progressLabel || 'Đã xuất xong (.pptx)'}</span>
          </>
        ) : (
          <>
            <Download className="h-4 w-4" />
            <span>{status === 'error' ? progressLabel : label}</span>
          </>
        )}
      </button>
    );
  }

  return (
    <button
      type="button"
      data-testid={testId}
      disabled={status === 'exporting'}
      onClick={() => void handleExport()}
      title="Xuất toàn bộ slide ra tệp PowerPoint (.pptx)"
      className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-[#2F6F6B]/45 bg-[#FBF8F1] px-3 text-xs font-bold text-[#2F6F6B] transition-colors hover:bg-[#2F6F6B] hover:text-white disabled:opacity-60 ${className}`}
    >
      {status === 'exporting' ? (
        <>
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          <span>Đang xuất…</span>
        </>
      ) : status === 'done' ? (
        <>
          <Check className="h-3.5 w-3.5" />
          <span>Đã tải .pptx</span>
        </>
      ) : (
        <>
          <FileDown className="h-3.5 w-3.5" />
          <span>{status === 'error' ? 'Lỗi xuất' : label}</span>
        </>
      )}
    </button>
  );
};

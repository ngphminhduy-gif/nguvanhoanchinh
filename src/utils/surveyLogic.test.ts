import test from 'node:test';
import assert from 'node:assert/strict';
import {
  advanceSlideOrStep,
  aggregateRound1,
  aggregateRound2,
  computeScaledCounterSize,
  filterVisibleResponses,
  generateRehearsalResponses,
  getAutoSurveyTransition,
  getEffectiveRemainingMs,
  getNextActionPreview,
  getVisibleSlides,
  isSlideHiddenForMode,
  isValidRound1Answers,
  isValidRound2Answers,
  retreatSlideOrStep,
  sortChartDataDesc
} from './surveyLogic';
import {
  buildYouTubeEmbedUrl,
  formatFileSize,
  formatVideoClock,
  parseVideoSource,
  validateLocalVideoFile,
  validateVideoUrlInput
} from './videoHelpers';
import { buildPresentationPptx } from './pptxExport';
import {
  buildHashShareViewUrl,
  buildHashSurveyUrl,
  formatShortDisplayUrl,
  isReadOnlyShareHash,
  isViewerSessionLocked,
  lockViewerSession,
  parseHashRoute,
  validatePublicUrl
} from './routing';
import {
  calculateStageScale,
  classifySwipeGesture,
  collectImageCredits,
  formatSecondsClock,
  isProjectorAlive,
  shouldAcceptRapidAction
} from './presentationHelpers';
import {
  SLIDES,
  ALLOWED_ASSET_SLOTS,
  SURVEY_DURATION_MS,
  IMAGE_LAYOUTS_BY_ID,
  getSlidePairTransition,
  imageLayouts,
  members
} from '../content/slides';
import { MOTION_TOKENS, getDurationSec } from '../styles/motionTokens';
import {
  buildPresetSwitchLayoutPatch,
  buildPromoteVaultSlotPatch,
  createHistoryState,
  duplicateSlideCard,
  mergeSlideWithOverride,
  parseOverridesBackup,
  pushHistoryState,
  redoHistoryState,
  resolveEffectiveImageLayout,
  resolveSlidesWithOverrides,
  sanitizeImageTransform,
  sanitizeMediaUrl,
  sanitizePlainText,
  sanitizePresentationOverrides,
  serializeOverridesBackup,
  snapPctToGrid,
  undoHistoryState
} from './slideOverrides';

test('parseHashRoute handles all 4 app views and legacy query fallback', () => {
  assert.deepEqual(parseHashRoute(''), { view: 'picker' });
  assert.deepEqual(parseHashRoute('#/'), { view: 'picker' });
  assert.deepEqual(parseHashRoute('#/chieu'), { view: 'chieu' });
  assert.deepEqual(parseHashRoute('#/dieu-hanh'), { view: 'dieu-hanh', autoRehearsal: false });
  assert.deepEqual(parseHashRoute('#/dieu-hanh?rehearsal=1'), { view: 'dieu-hanh', autoRehearsal: true });
  assert.deepEqual(parseHashRoute('#/khao-sat'), { view: 'khao-sat' });
  assert.deepEqual(parseHashRoute('#/khao-sat/1'), { view: 'khao-sat', round: 1 });
  assert.deepEqual(parseHashRoute('#/khao-sat/2'), { view: 'khao-sat', round: 2 });
  assert.deepEqual(parseHashRoute('#/xem'), { view: 'xem' });
  assert.deepEqual(parseHashRoute('#/xem/5'), { view: 'xem', initialSlide: 5 });
  assert.deepEqual(parseHashRoute('#/xem/99'), { view: 'xem', initialSlide: SLIDES.length });
  assert.equal(isReadOnlyShareHash('#/xem/5'), true);
  assert.equal(isReadOnlyShareHash('#/chieu'), false);
  assert.equal(isViewerSessionLocked(), false);
  lockViewerSession();
  assert.equal(buildHashShareViewUrl('https://lop12a.run.app/#/'), 'https://lop12a.run.app/#/xem');
  assert.deepEqual(parseHashRoute('', '?view=survey'), { view: 'khao-sat' });
  assert.deepEqual(parseHashRoute('', '?view=survey&round=2'), { view: 'khao-sat', round: 2 });
});

test('validatePublicUrl and buildHashSurveyUrl enforce https and warn on localhost/IP/iframe', () => {
  const empty = validatePublicUrl('   ', false);
  assert.equal(empty.isEmpty, true);
  assert.equal(buildHashSurveyUrl('', 1), '');

  const localWarn = validatePublicUrl('http://localhost:3000', false);
  assert.equal(localWarn.isValidHttps, false);
  assert.ok(localWarn.warnings.length >= 2);

  const ipWarn = validatePublicUrl('https://192.168.1.10:3000', false);
  assert.ok(ipWarn.warnings.some((w) => w.includes('Deploy')));

  const iframeWarn = validatePublicUrl('https://lop12a.run.app/', true);
  assert.equal(iframeWarn.isValidHttps, true);
  assert.ok(iframeWarn.warnings.length >= 1);

  const clean = validatePublicUrl('https://lop12a.run.app/#/', false);
  assert.equal(clean.isValidHttps, true);
  assert.equal(clean.warnings.length, 0);
  assert.equal(buildHashSurveyUrl(clean.normalizedUrl), 'https://lop12a.run.app/#/khao-sat');
  assert.equal(buildHashSurveyUrl(clean.normalizedUrl, 1), 'https://lop12a.run.app/#/khao-sat/1');
  assert.equal(formatShortDisplayUrl('https://lop12a.run.app/#/khao-sat'), 'lop12a.run.app/#/khao-sat');
});

test('progressive step navigation steps through all slides cleanly starting at mo-dau', () => {
  // Slide 1 (mo-dau, 0 steps) -> Slide 2 (bia, 0 steps) -> Slide 3 (lien-he, step 0 ghost of 4 steps)
  assert.deepEqual(advanceSlideOrStep(1, 0), { slide: 2, step: 0, slideChanged: true });
  assert.deepEqual(advanceSlideOrStep(2, 0), { slide: 3, step: 0, slideChanged: true });
  assert.deepEqual(advanceSlideOrStep(3, 0), { slide: 3, step: 1, slideChanged: false });
  // Slide 4 (khong-gian-so, 3 steps) -> Slide 5 (be-phong, 0 steps)
  assert.deepEqual(advanceSlideOrStep(4, 3), { slide: 5, step: 0, slideChanged: true });
  // Slide 5 (be-phong, 3 steps) -> Slide 6 (luc-can, step 0 ghost of 3 steps)
  assert.deepEqual(advanceSlideOrStep(5, 2), { slide: 5, step: 3, slideChanged: false });
  assert.deepEqual(advanceSlideOrStep(5, 3), { slide: 6, step: 0, slideChanged: true });
  // Going back from slide 6 step 1 dims item 1 back to step 0; from step 0 returns to slide 5 step 3
  assert.deepEqual(retreatSlideOrStep(6, 1), { slide: 6, step: 0, slideChanged: false });
  assert.deepEqual(retreatSlideOrStep(6, 0), { slide: 5, step: 3, slideChanged: true });
  // Slide 10 (qr-khao-sat, 0 steps) -> Slide 11 (kq-khao-sat-2, 0 steps); going back returns to slide 10 step 0
  assert.deepEqual(advanceSlideOrStep(10, 0), { slide: 11, step: 0, slideChanged: true });
  assert.deepEqual(retreatSlideOrStep(11, 0), { slide: 10, step: 0, slideChanged: true });

  assert.ok(getNextActionPreview(5, 0).includes('Bước 1/3'));
  assert.ok(getNextActionPreview(5, 1).includes('Bước 2/3'));
  assert.ok(getNextActionPreview(5, 3).includes('Slide 6'));
});

test('filterVisibleResponses and aggregations work accurately', () => {
  const responses = [
    { id: '1_a', round: 1 as const, answers: { hours: '1to3' as const, culture: 'often' as const, view: 'booster' as const }, createdAtMs: 1000, fake: false },
    { id: '1_b', round: 1 as const, answers: { hours: '3to5' as const, culture: 'rarely' as const, view: 'barrier' as const }, createdAtMs: 3000, fake: false },
    { id: 'fake_1_1', round: 1 as const, answers: { hours: 'gt5' as const, culture: 'never' as const, view: 'depends' as const }, createdAtMs: 3500, fake: true },
    {
      id: '2_a',
      round: 2 as const,
      answers: {
        actions: ['follow' as const, 'vietnamese' as const]
      },
      createdAtMs: 4000,
      fake: false
    },
    {
      id: '2_legacy',
      round: 2 as const,
      answers: { actions: ['share' as const] },
      createdAtMs: 4500,
      fake: false
    }
  ];

  assert.equal(filterVisibleResponses(responses, 1, false).length, 2);
  assert.equal(filterVisibleResponses(responses, 1, true).length, 3);
  assert.equal(filterVisibleResponses(responses, 1, true, 2000).length, 2);

  const agg1 = aggregateRound1(filterVisibleResponses(responses, 1, false));
  assert.equal(agg1.totalResponses, 2);
  assert.equal(agg1.hours.find((h) => h.key === '1to3')?.percent, 50);

  const agg2 = aggregateRound2(filterVisibleResponses(responses, 2, false));
  assert.equal(agg2.totalRespondents, 2);
  assert.equal(agg2.totalActionsCommitted, 3);

  const sorted2 = sortChartDataDesc(agg2.actions);
  assert.ok(sorted2[0].count >= sorted2[1].count && sorted2[1].count >= sorted2[2].count);
});

test('validation, rehearsal generator, auto-survey transitions, countdown & counter scale pass', () => {
  assert.equal(isValidRound1Answers({ hours: 'lt1', culture: 'often', view: 'booster' }), true);
  assert.equal(isValidRound2Answers({ actions: ['follow'] }), true);
  assert.equal(isValidRound2Answers({ actions: [] }), false);

  const fake2 = generateRehearsalResponses(2, 20, 10000);
  assert.equal(fake2.length, 20);
  assert.ok(fake2.every((i) => i.fake === true && Array.isArray((i.answers as { actions: string[] }).actions)));

  // Cam kết hành động QR survey with 2:30 server countdown: auto-starts on qr-khao-sat (#10), stays running on kq-khao-sat-2 (#11), closes when leaving {10, 11}
  const tNow = 1000000;
  const qrNum = SLIDES.find((s) => s.id === 'qr-khao-sat')!.number;
  const r2Num = SLIDES.find((s) => s.id === 'kq-khao-sat-2')!.number;
  assert.equal(r2Num, qrNum + 1);
  assert.deepEqual(
    getAutoSurveyTransition(qrNum - 1, qrNum, { round1Open: false, round2Open: false, surveyStatus: 'idle' }, tNow),
    {
      round1Open: false,
      round2Open: true,
      surveyStatus: 'running',
      closesAtMs: tNow + SURVEY_DURATION_MS,
      pausedRemainingMs: null
    }
  );
  assert.deepEqual(
    getAutoSurveyTransition(qrNum, r2Num, { round1Open: false, round2Open: true, surveyStatus: 'running', closesAtMs: tNow + 60000 }, tNow),
    null
  );
  assert.deepEqual(
    getAutoSurveyTransition(r2Num, r2Num + 1, { round1Open: false, round2Open: true, surveyStatus: 'running', closesAtMs: tNow + 60000 }, tNow),
    {
      round1Open: false,
      round2Open: false,
      surveyStatus: 'closed',
      closesAtMs: tNow,
      pausedRemainingMs: null
    }
  );
  assert.deepEqual(getAutoSurveyTransition(4, 5, { round1Open: false, round2Open: false, surveyStatus: 'idle' }, tNow), null);
  assert.deepEqual(getAutoSurveyTransition(12, 13, { round1Open: false, round2Open: false, surveyStatus: 'closed' }, tNow), null);

  // Scaled counter grows smoothly from 120px (0) to 280px (40+)
  assert.equal(computeScaledCounterSize(0), 120);
  assert.equal(computeScaledCounterSize(20), 200);
  assert.equal(computeScaledCounterSize(40), 280);
  assert.equal(computeScaledCounterSize(99), 280);

  // Remaining clock states
  assert.equal(getEffectiveRemainingMs({ surveyStatus: 'idle', closesAtMs: null, pausedRemainingMs: null, round1Open: false, round2Open: false }, tNow), SURVEY_DURATION_MS);
  assert.equal(getEffectiveRemainingMs({ surveyStatus: 'running', closesAtMs: tNow + 45000, pausedRemainingMs: null, round1Open: false, round2Open: true }, tNow), 45000);
  assert.equal(getEffectiveRemainingMs({ surveyStatus: 'paused', closesAtMs: null, pausedRemainingMs: 90000, round1Open: false, round2Open: false }, tNow), 90000);
  assert.equal(getEffectiveRemainingMs({ surveyStatus: 'closed', closesAtMs: tNow - 5000, pausedRemainingMs: null, round1Open: false, round2Open: false }, tNow), 0);

  assert.equal(formatSecondsClock(75), '01:15');
  assert.ok(Math.abs(calculateStageScale(1920, 1080, 0) - 1) < 0.001);

  const credits = collectImageCredits(
    { slide1_hero: { slotId: 'slide1_hero', dataUrl: 'd', caption: 'Ảnh: Wikimedia', updatedAt: 1 } },
    ['slide1_hero']
  );
  assert.deepEqual(credits, [{ slotId: 'slide1_hero', caption: 'Ảnh: Wikimedia' }]);
});

test('motion tokens, slide effect config integrity, and full reversible step navigation pass', () => {
  assert.equal(MOTION_TOKENS.durationMs.fast, 200);
  assert.equal(MOTION_TOKENS.durationMs.medium, 400);
  assert.equal(MOTION_TOKENS.durationMs.slow, 700);
  assert.equal(MOTION_TOKENS.durationMs.reduced, 150);
  assert.ok(MOTION_TOKENS.staggerMs >= 80 && MOTION_TOKENS.staggerMs <= 120);
  assert.ok(MOTION_TOKENS.parallaxMaxPx <= 8);
  assert.equal(getDurationSec('slow', false), 0.7);
  assert.equal(getDurationSec('slow', true), 0.15);

  assert.equal(SLIDES.length, 15);
  const intro = SLIDES[0];
  assert.equal(intro.id, 'mo-dau');
  assert.equal(intro.number, 1);
  assert.equal(intro.hidden, false);
  assert.equal(intro.stepsCount, 0);
  assert.equal(intro.partIndex, 0);
  assert.equal(intro.speakerNotes, '(Phát video mở đầu 35–40 giây)');

  const closing = SLIDES[SLIDES.length - 1];
  assert.equal(closing.id, 'ket-thuc');
  assert.equal(closing.number, SLIDES.length);
  assert.equal(closing.stepsCount, 0);
  assert.deepEqual(closing.stepPreviews, []);
  assert.equal(closing.speakerNotes, '(Lời cảm ơn và mời thầy cô, các bạn đặt câu hỏi, trao đổi)');

  for (const s of SLIDES) {
    assert.ok(
      s.transitionMode === 'morph' ||
      s.transitionMode === 'fade-through' ||
      s.transitionMode === 'slide-push' ||
      s.transitionMode === 'zoom-through' ||
      s.transitionMode === 'return-drum'
    );
    assert.ok(s.effects !== undefined);
    if (s.stepsCount > 0) {
      assert.equal(s.stepPreviews.length, s.stepsCount);
    }
  }

  // Forward all the way from slide 1 (mo-dau) to last slide (ket-thuc) step end, then reverse back identically
  const trail: Array<{ slide: number; step: number }> = [{ slide: 1, step: 0 }];
  let cur = { slide: 1, step: 0 };
  for (let i = 0; i < 80; i++) {
    const next = advanceSlideOrStep(cur.slide, cur.step);
    if (next.slide === cur.slide && next.step === cur.step) break;
    cur = { slide: next.slide, step: next.step };
    trail.push(cur);
  }
  assert.equal(cur.slide, SLIDES.length);
  assert.equal(cur.step, SLIDES[SLIDES.length - 1].stepsCount);
  assert.deepEqual(advanceSlideOrStep(cur.slide, cur.step), {
    slide: SLIDES.length,
    step: SLIDES[SLIDES.length - 1].stepsCount,
    slideChanged: false
  });

  for (let i = trail.length - 1; i > 0; i--) {
    const back = retreatSlideOrStep(trail[i].slide, trail[i].step);
    assert.deepEqual({ slide: back.slide, step: back.step }, trail[i - 1]);
  }

  // Pair transitions use SlideId and remain reversible on ◀
  assert.deepEqual(getSlidePairTransition('mo-dau', 'bia'), {
    effect: 'fade-through',
    durationMs: 400,
    label: 'Mờ qua'
  });
  assert.deepEqual(getSlidePairTransition('bia', 'mo-dau'), {
    effect: 'fade-through',
    durationMs: 400,
    label: 'Mờ qua'
  });
  assert.deepEqual(getSlidePairTransition('bia', 'lien-he'), {
    effect: 'drum-ripple',
    durationMs: 700,
    label: 'Vòng trống đồng lan tỏa'
  });
  assert.deepEqual(getSlidePairTransition('lien-he', 'bia'), {
    effect: 'drum-ripple',
    durationMs: 700,
    label: 'Vòng trống đồng lan tỏa'
  });
  assert.deepEqual(getSlidePairTransition('y-nghia', 'thanh-vien'), {
    effect: 'fade-through',
    durationMs: 300,
    label: 'Mờ qua'
  });
  assert.deepEqual(getSlidePairTransition('thanh-vien', 'y-nghia'), {
    effect: 'fade-through',
    durationMs: 300,
    label: 'Mờ qua'
  });
  const skippedClosingSlides = SLIDES.map((s) =>
    s.id === 'video-ket' ? { ...s, skipIfNoVideo: true } : s
  );
  const visibleDefaultPresent = getVisibleSlides(SLIDES, 'present');
  const visibleSkippedPresent = getVisibleSlides(skippedClosingSlides, 'present');
  assert.equal(getSlidePairTransition('khong-gian-so', 'be-phong').effect, 'open-light');
  assert.equal(getSlidePairTransition('cung-dong-hanh', 'qr-khao-sat').effect, 'fade-through');
  assert.equal(getSlidePairTransition('qr-khao-sat', 'kq-khao-sat-2').effect, 'fade-through');
  assert.equal(getSlidePairTransition('kq-khao-sat-2', 'y-nghia').effect, 'return-drum');
  assert.deepEqual(getSlidePairTransition('thanh-vien', 'video-ket'), {
    effect: 'tron-dong-mo',
    durationMs: 900,
    label: 'Trống đồng mở'
  });
  assert.deepEqual(getSlidePairTransition('video-ket', 'thanh-vien'), {
    effect: 'tron-dong-mo',
    durationMs: 900,
    label: 'Trống đồng mở'
  });
  assert.deepEqual(getSlidePairTransition('video-ket', 'ket-thuc'), {
    effect: 'toi-dan-tron-moc',
    durationMs: 1300,
    label: 'Video tối dần – Trống mọc'
  });
  assert.deepEqual(getSlidePairTransition('ket-thuc', 'video-ket'), {
    effect: 'toi-dan-tron-moc',
    durationMs: 1300,
    label: 'Video tối dần – Trống mọc'
  });
  assert.equal(
    getSlidePairTransition('thanh-vien', 'ket-thuc', visibleSkippedPresent).effect,
    'sunrise-drum'
  );
  assert.equal(
    getSlidePairTransition('ket-thuc', 'thanh-vien', visibleSkippedPresent).effect,
    'sunrise-drum'
  );
  assert.equal(getSlidePairTransition('mo-dau', 'lien-he').effect, 'fade-through');

  // Visible slides filtering: video-ket is ALWAYS visible by default unless skipIfNoVideo is enabled; unpopulated mo-dau hidden in viewer
  assert.equal(getVisibleSlides(SLIDES, 'edit').length, SLIDES.length);
  assert.equal(visibleDefaultPresent.length, SLIDES.length);
  assert.equal(visibleDefaultPresent.some((s) => s.id === 'video-ket'), true);
  assert.equal(visibleSkippedPresent.length, SLIDES.length - 1);
  assert.equal(visibleSkippedPresent.some((s) => s.id === 'video-ket'), false);

  const viewerDefault = getVisibleSlides(SLIDES, 'viewer');
  assert.equal(viewerDefault.length, SLIDES.length - 1);
  assert.equal(viewerDefault[0].id, 'bia');
  assert.equal(viewerDefault.some((s) => s.id === 'video-ket'), true);

  const withBothVideos = SLIDES.map((s) =>
    s.id === 'mo-dau'
      ? { ...s, videoUrl: 'https://cdn.example.com/intro.mp4' }
      : s.id === 'video-ket'
        ? { ...s, skipIfNoVideo: true, videoUrl: '/assets/video-ket.mp4' }
        : s
  );
  assert.equal(getVisibleSlides(withBothVideos, 'present').length, SLIDES.length);
  assert.equal(getVisibleSlides(withBothVideos, 'viewer').length, SLIDES.length);

  const hiddenIntro = withBothVideos.map((s) =>
    s.id === 'mo-dau' ? { ...s, hidden: true } : s
  );
  assert.equal(getVisibleSlides(hiddenIntro, 'present').length, SLIDES.length - 1);
  assert.equal(getVisibleSlides(hiddenIntro, 'present')[0].id, 'bia');
  assert.equal(getVisibleSlides(hiddenIntro, 'viewer').length, SLIDES.length - 1);
});

test('console safety helpers guard rapid Next clicks, swipe gestures, and projector presence', () => {
  assert.equal(shouldAcceptRapidAction(1000, 1100, 150), false);
  assert.equal(shouldAcceptRapidAction(1000, 1149, 150), false);
  assert.equal(shouldAcceptRapidAction(1000, 1150, 150), true);

  assert.equal(classifySwipeGesture(-80, 10), 'next');
  assert.equal(classifySwipeGesture(80, -15), 'prev');
  assert.equal(classifySwipeGesture(-25, 0), null);
  assert.equal(classifySwipeGesture(-60, 55), null);

  assert.equal(isProjectorAlive(10000, 14000, 7000), true);
  assert.equal(isProjectorAlive(10000, 18000, 7000), false);
  assert.equal(isProjectorAlive(null, 18000, 7000), false);
});

test('slideOverrides sanitization strips HTML brackets, enforces bounds, and preserves base SLIDES', () => {
  const dirty = '<script>alert(1)</script>Tiêu đề mới';
  const clean = sanitizePlainText(dirty, 30);
  assert.equal(clean.includes('<'), false);
  assert.equal(clean.includes('>'), false);
  assert.ok(clean.startsWith('scriptalert(1)/scriptTiêu đề'));

  assert.equal(sanitizeMediaUrl('https://cdn.example.com/intro.mp4'), 'https://cdn.example.com/intro.mp4');
  assert.equal(sanitizeMediaUrl('javascript:alert(1)'), '');
  assert.equal(sanitizeMediaUrl('/assets/demo.mp4'), '/assets/demo.mp4');

  const sanitized = sanitizePresentationOverrides({
    version: 1,
    groupName: '  Nhóm 1 · 12A1  ',
    shareViewEnabled: false,
    slides: {
      1: {
        title: '<b>Tiêu đề</b>',
        speakerNotes: 'Ghi chú đã sửa',
        videoUrl: 'https://cdn.example.com/clip.mp4',
        imageLayout: {
          frameMeta: {
            slide1_hero: { opacity: 45, brightness: 120, widthPct: 125, heightPct: 90 }
          },
          cardSizes: {
            's2-1': { wPct: 95, hPct: 110 }
          }
        }
      },
      99: { title: 'Không hợp lệ' }
    }
  });
  assert.equal(sanitized.shareViewEnabled, false);
  assert.equal(sanitized.slides[99], undefined);
  assert.equal(sanitized.slides[1]?.title, 'bTiêu đề/b');
  assert.equal(sanitized.slides[1]?.videoUrl, 'https://cdn.example.com/clip.mp4');
  assert.deepEqual(sanitized.slides[1]?.imageLayout?.frameMeta?.slide1_hero, {
    opacity: 45,
    brightness: 120,
    widthPct: 125,
    heightPct: 90
  });
  assert.deepEqual(sanitized.slides[1]?.imageLayout?.cardSizes?.['s2-1'], { wPct: 95, hPct: 110 });

  const biaBase = SLIDES.find((s) => s.id === 'bia')!;
  const baseTitle = biaBase.title;
  const merged = mergeSlideWithOverride(biaBase, sanitized.slides[1]);
  assert.equal(merged.title, 'bTiêu đề/b');
  assert.equal(biaBase.title, baseTitle);

  const lienHeSlide = SLIDES.find((s) => s.id === 'lien-he')!;
  const resolved = resolveSlidesWithOverrides(SLIDES, {
    version: 1,
    slides: {
      [lienHeSlide.number]: {
        cards: [
          { id: 'c1', title: 'T1', description: 'D1' },
          { id: 'c2', title: 'T2', description: 'D2' },
          { id: 'c3', title: 'T3', description: 'D3' },
          { id: 'c4', title: 'T4', description: 'D4' },
          { id: 'c5', title: 'T5', description: 'D5' }
        ],
        stepPreviews: ['B1', 'B2', 'B3', 'B4', 'B5']
      }
    },
    updatedAtMs: 123
  });
  const resolvedLienHe = resolved.find((s) => s.id === 'lien-he')!;
  assert.equal(resolvedLienHe.stepsCount, 5);
  assert.deepEqual(advanceSlideOrStep(lienHeSlide.number, 4, resolved), {
    slide: lienHeSlide.number,
    step: 5,
    slideChanged: false
  });
  assert.ok(getNextActionPreview(lienHeSlide.number, 4, resolved).includes('B5'));
});

test('overrides history supports >= 35 undo/redo steps and JSON backup validates cleanly', () => {
  let history = createHistoryState({ version: 1, slides: {}, updatedAtMs: 1 });
  for (let i = 1; i <= 35; i++) {
    history = pushHistoryState(history, {
      version: 1,
      slides: { 1: { title: `Tiêu đề lần ${i}` } },
      updatedAtMs: i
    });
  }
  assert.equal(history.past.length, 35);
  assert.equal(history.present.slides[1]?.title, 'Tiêu đề lần 35');

  for (let i = 0; i < 35; i++) {
    history = undoHistoryState(history);
  }
  assert.equal(history.past.length, 0);
  assert.equal(history.present.slides[1]?.title, undefined);
  assert.equal(history.future.length, 35);

  history = redoHistoryState(history);
  assert.equal(history.present.slides[1]?.title, 'Tiêu đề lần 1');

  const json = serializeOverridesBackup(history.present);
  const parsedOk = parseOverridesBackup(json);
  assert.equal(parsedOk.ok, true);
  assert.equal(parsedOk.overrides?.slides[1]?.title, 'Tiêu đề lần 1');

  const parsedBad = parseOverridesBackup('{"invalid": true}');
  assert.equal(parsedBad.ok, false);

  const clampedTransform = sanitizeImageTransform({
    offsetX: 120,
    offsetY: -80,
    zoom: 5,
    fit: 'contain',
    radius: 'full',
    rotateDeg: 90
  });
  assert.deepEqual(clampedTransform, {
    offsetX: 50,
    offsetY: -50,
    zoom: 2.5,
    fit: 'contain',
    radius: 'full',
    rotateDeg: 90
  });
});

test('full-screen editor routing, QR preset restrictions, and multi-frame credits pass', () => {
  assert.deepEqual(parseHashRoute('#/dieu-hanh/sua'), { view: 'dieu-hanh-sua' });
  assert.deepEqual(parseHashRoute('#/dieu-hanh/sua?foo=bar'), { view: 'dieu-hanh-sua' });

  // QR slide locks to 'none'; bon-viec-lam-ngay, cung-dong-hanh, kq-khao-sat-2 allow all 3 presets + 'none'
  const byId = (id: (typeof SLIDES)[number]['id']) => SLIDES.find((s) => s.id === id)!;
  assert.equal(byId('dinh-huong').stepsCount, 2);
  assert.equal(byId('bon-viec-lam-ngay').stepsCount, 4);
  assert.equal(byId('cung-dong-hanh').stepsCount, 3);
  assert.equal(byId('kq-khao-sat-2').stepsCount, 2);
  assert.deepEqual(byId('qr-khao-sat').allowedImageLayouts, ['none']);
  assert.deepEqual(byId('bon-viec-lam-ngay').allowedImageLayouts, ['none', 'side-large', 'strip-3', 'grid-2x2']);
  assert.deepEqual(byId('cung-dong-hanh').allowedImageLayouts, ['none', 'side-large', 'strip-3', 'grid-2x2']);
  assert.deepEqual(byId('kq-khao-sat-2').allowedImageLayouts, ['none', 'side-large', 'strip-3', 'grid-2x2']);

  const credits = collectImageCredits(
    {
      slide1_hero: { slotId: 'slide1_hero', dataUrl: 'd1', caption: 'Bảo tàng Lịch sử', updatedAt: 1 },
      slide2_f2: { slotId: 'slide2_f2', dataUrl: 'd2', caption: 'Tư liệu VTV7', updatedAt: 2 },
      slide2_f3: { slotId: 'slide2_f3', dataUrl: 'd2b', caption: 'Tư liệu VTV7', updatedAt: 3 },
      slide6_f3: { slotId: 'slide6_f3', dataUrl: '', caption: 'Không có ảnh nên bỏ qua', updatedAt: 4 }
    },
    ALLOWED_ASSET_SLOTS
  );
  assert.deepEqual(credits, [
    { slotId: 'slide1_hero', caption: 'Bảo tàng Lịch sử' },
    { slotId: 'slide2_f2', caption: 'Tư liệu VTV7' }
  ]);
});

test('non-destructive preset switch, vault promotion, card duplication, and grid snapping work cleanly', () => {
  const slide2 = SLIDES.find((s) => s.id === 'lien-he')!;
  const assets = {
    slide2_main: { slotId: 'slide2_main' as const, dataUrl: 'img1', caption: 'Ảnh 1', updatedAt: 1 },
    slide2_f2: { slotId: 'slide2_f2' as const, dataUrl: 'img2', caption: 'Ảnh 2', updatedAt: 2 },
    slide2_f3: { slotId: 'slide2_f3' as const, dataUrl: 'img3', caption: 'Ảnh 3', updatedAt: 3 },
    slide2_f4: { slotId: 'slide2_f4' as const, dataUrl: 'img4', caption: 'Ảnh 4', updatedAt: 4 }
  };

  // Switch from 4-frame grid to 1-frame side-large: 1 active, 3 safely preserved in vault
  const toSide = buildPresetSwitchLayoutPatch(slide2, undefined, 'side-large', assets);
  assert.equal(toSide.presetId, 'side-large');
  assert.deepEqual(toSide.activeSlotIds, ['slide2_main']);
  assert.deepEqual(toSide.vaultSlotIds, ['slide2_f2', 'slide2_f3', 'slide2_f4']);

  // Promote a vault image into active frame swaps cleanly without losing displaced photo
  const promoted = buildPromoteVaultSlotPatch(slide2, { imageLayout: toSide }, 'slide2_f3', assets, 0);
  assert.deepEqual(promoted.activeSlotIds, ['slide2_f3']);
  assert.ok(promoted.vaultSlotIds?.includes('slide2_main'));
  assert.ok(promoted.vaultSlotIds?.includes('slide2_f2'));
  assert.ok(promoted.vaultSlotIds?.includes('slide2_f4'));

  // Switch to 'none': all 4 remain safely in vault
  const toNone = buildPresetSwitchLayoutPatch(slide2, { imageLayout: promoted }, 'none', assets);
  const resolvedNone = resolveEffectiveImageLayout(slide2, { imageLayout: toNone }, assets);
  assert.equal(resolvedNone.activeSlots.length, 0);
  assert.equal(resolvedNone.vaultSlots.length, 4);

  // Duplicate card respects max bounds and generates distinct ID
  const duped = duplicateSlideCard(slide2.cards ?? [], 0, 6);
  assert.equal(duped.length, (slide2.cards?.length ?? 0) + 1);
  assert.notEqual(duped[0].id, duped[1].id);
  assert.ok(duped[1].title.includes('(bản sao)'));
  const maxed = duplicateSlideCard(duped, 0, duped.length);
  assert.equal(maxed.length, duped.length);

  // Grid snapping snaps near zero cleanly and rounds elsewhere
  assert.equal(snapPctToGrid(0.9), 0);
  assert.equal(snapPctToGrid(-1.1), 0);
  assert.equal(snapPctToGrid(4.6), 5);
});

test('IMAGE_LAYOUTS_BY_ID and imageLayouts declarations for lien-he, be-phong, luc-can, dinh-huong match 1920x1080 bounds', () => {
  const byId = (id: (typeof SLIDES)[number]['id']) => SLIDES.find((s) => s.id === id)!;
  for (const id of ['lien-he', 'be-phong', 'luc-can', 'dinh-huong'] as const) {
    const cfg = IMAGE_LAYOUTS_BY_ID[id];
    const numCfg = imageLayouts[byId(id).number];
    assert.ok(cfg, `Missing IMAGE_LAYOUTS_BY_ID[${id}]`);
    assert.deepEqual(cfg, numCfg);
    assert.equal(cfg.canvasWidth, 1920);
    assert.equal(cfg.canvasHeight, 1080);
    assert.equal(cfg.marginX, 80);
    assert.equal(cfg.contentWidth, 1760);
    assert.equal(cfg.contentHeight, 760);
  }

  // lien-he: 1210px 2x2 grid (589x364 cards) + 518px right column with 2 frames (518x364) at reveal steps 2 & 4
  const lienHeCfg = IMAGE_LAYOUTS_BY_ID['lien-he']!;
  assert.equal(lienHeCfg.gridWidth, 1210);
  assert.equal(lienHeCfg.cardWidth, 589);
  assert.equal(lienHeCfg.cardHeight, 364);
  assert.equal(lienHeCfg.imageColWidth, 518);
  assert.equal(lienHeCfg.frames.length, 2);
  assert.equal(lienHeCfg.frames[0].width, 518);
  assert.equal(lienHeCfg.frames[0].height, 364);
  assert.equal(lienHeCfg.frames[0].badgeTone, 'jade');
  assert.equal(lienHeCfg.frames[0].revealStep, 2);
  assert.equal(lienHeCfg.frames[1].badgeTone, 'crimson');
  assert.equal(lienHeCfg.frames[1].revealStep, 4);

  // be-phong & luc-can share identical 3-column 560px grid for smooth tone-morph
  const bePhongCfg = IMAGE_LAYOUTS_BY_ID['be-phong']!;
  const lucCanCfg = IMAGE_LAYOUTS_BY_ID['luc-can']!;
  assert.equal(bePhongCfg.colWidth, 560);
  assert.equal(bePhongCfg.gapX, 40);
  assert.equal(bePhongCfg.frames.length, 3);
  assert.deepEqual(bePhongCfg.frames.map((f) => [f.width, f.height, f.revealStep]), [
    [560, 340, 1],
    [560, 340, 2],
    [560, 340, 3]
  ]);
  assert.equal(lucCanCfg.colWidth, 560);
  assert.equal(lucCanCfg.gapX, 40);
  assert.equal(lucCanCfg.gapY, 32);
  assert.equal(lucCanCfg.frames.length, 3);
  assert.deepEqual(
    lucCanCfg.frames.map((f) => [f.slotId, f.colIndex, f.width, f.height, f.badgeText, f.badgeTone, f.revealStep]),
    [
      ['slide7_main', 0, 560, 300, 'Minh chứng', 'crimson', 1],
      ['slide7_f2', 1, 560, 300, 'Minh chứng', 'crimson', 2],
      ['slide7_f3', 2, 560, 300, 'Minh chứng', 'crimson', 3]
    ]
  );
  const lucCanDef = byId('luc-can');
  assert.equal(lucCanDef.defaultImageLayout, 'strip-3');

  // Migrated old slide7_main stays in col 1 and extra slot slide7_f4 is safely preserved in vault
  const resolvedLucCan = resolveEffectiveImageLayout(lucCanDef, undefined, {
    slide7_main: { slotId: 'slide7_main', dataUrl: 'old-wide-img', caption: 'Nguồn cũ', updatedAt: 1 },
    slide7_f4: { slotId: 'slide7_f4', dataUrl: 'extra-img', caption: 'Ảnh dư', updatedAt: 2 }
  });
  assert.equal(resolvedLucCan.activeSlots[0], 'slide7_main');
  assert.ok(resolvedLucCan.activeSlots.includes('slide7_f4') || resolvedLucCan.vaultSlots.includes('slide7_f4'));

  // dinh-huong: 2 equal 840px columns, max 840x400 image shrinking min 360px
  const dinhHuongCfg = IMAGE_LAYOUTS_BY_ID['dinh-huong']!;
  assert.equal(dinhHuongCfg.colWidth, 840);
  assert.equal(dinhHuongCfg.gapX, 80);
  assert.equal(dinhHuongCfg.frames.length, 2);
  assert.equal(dinhHuongCfg.frames[0].width, 840);
  assert.equal(dinhHuongCfg.frames[0].height, 400);
  assert.equal(dinhHuongCfg.frames[0].minHeight, 360);
  assert.equal(dinhHuongCfg.frames[0].revealStep, 1);
  assert.equal(dinhHuongCfg.frames[1].revealStep, 2);
});

test('opening video helpers parse mp4/project paths/YouTube, enforce size caps, and preserve viewer visibility', () => {
  assert.deepEqual(parseVideoSource(''), { kind: 'none' });
  assert.deepEqual(parseVideoSource('/assets/mo-dau.mp4'), {
    kind: 'url',
    src: '/assets/mo-dau.mp4',
    isRelative: true
  });
  assert.deepEqual(parseVideoSource('https://cdn.example.com/intro.webm'), {
    kind: 'url',
    src: 'https://cdn.example.com/intro.webm',
    isRelative: false
  });

  const ytWatch = parseVideoSource('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=5s');
  assert.equal(ytWatch.kind, 'youtube');
  if (ytWatch.kind === 'youtube') {
    assert.equal(ytWatch.youtubeId, 'dQw4w9WgXcQ');
  }
  const ytShort = parseVideoSource('https://youtu.be/dQw4w9WgXcQ');
  assert.equal(ytShort.kind, 'youtube');

  const embedUrl = buildYouTubeEmbedUrl('dQw4w9WgXcQ', false);
  assert.ok(embedUrl.includes('youtube-nocookie.com/embed/dQw4w9WgXcQ'));
  assert.ok(embedUrl.includes('controls=0'));
  assert.ok(embedUrl.includes('rel=0'));
  assert.ok(embedUrl.includes('enablejsapi=1'));

  assert.equal(validateVideoUrlInput('javascript:alert(1)').valid, false);
  assert.equal(validateVideoUrlInput('/assets/mo-dau.mp4').valid, true);
  assert.equal(validateVideoUrlInput('https://youtu.be/dQw4w9WgXcQ').valid, true);

  assert.equal(formatFileSize(500), '1 KB');
  assert.equal(formatFileSize(1024 * 1024 * 12.5), '12.5 MB');
  assert.equal(formatVideoClock(0), '00:00');
  assert.equal(formatVideoClock(38.6), '00:38');
  assert.equal(formatVideoClock(125), '02:05');

  assert.equal(validateLocalVideoFile({ name: 'clip.avi', type: 'video/avi', size: 1024 }).ok, false);
  assert.equal(
    validateLocalVideoFile({ name: 'too-big.mp4', type: 'video/mp4', size: 301 * 1024 * 1024 }).ok,
    false
  );
  const bigWarn = validateLocalVideoFile({
    name: 'heavy.mp4',
    type: 'video/mp4',
    size: 120 * 1024 * 1024
  });
  assert.equal(bigWarn.ok, true);
  assert.ok(bigWarn.warning && bigWarn.warning.includes('100MB'));

  const okFile = validateLocalVideoFile({
    name: 'intro.webm',
    type: 'video/webm',
    size: 15 * 1024 * 1024
  });
  assert.equal(okFile.ok, true);
  assert.equal(okFile.warning, undefined);

  const videoKetBase = SLIDES.find((s) => s.id === 'video-ket')!;
  assert.equal(videoKetBase.hidden, false);
  assert.equal(videoKetBase.skipIfNoVideo, false);
  assert.equal(videoKetBase.autoAdvanceOnEnd, false);
  assert.equal(isSlideHiddenForMode(videoKetBase, 'edit'), false);
  assert.equal(isSlideHiddenForMode(videoKetBase, 'present'), false);
  assert.equal(isSlideHiddenForMode(videoKetBase, 'viewer'), false);
  assert.equal(
    isSlideHiddenForMode({ ...videoKetBase, skipIfNoVideo: true }, 'present'),
    true
  );
  assert.equal(
    isSlideHiddenForMode({ ...videoKetBase, skipIfNoVideo: true }, 'viewer'),
    true
  );
  assert.equal(
    isSlideHiddenForMode({ ...videoKetBase, skipIfNoVideo: true, hasLocalVideo: true }, 'present'),
    false
  );
  assert.equal(getNextActionPreview(videoKetBase.number, 0, SLIDES), 'Bìa kết thúc');

  const sanitizedVideo = sanitizePresentationOverrides({
    version: 1,
    slides: {
      1: {
        hidden: false,
        videoFit: 'cover',
        hasLocalVideo: true,
        localVideoPoster: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
        localVideoMeta: {
          fileName: '<b>intro.mp4</b>',
          fileSizeBytes: 1048576,
          durationSec: 36.4,
          mimeType: 'video/mp4',
          updatedAtMs: 1700000000000
        }
      },
      2: {
        videoFit: 'stretch' as unknown as 'contain',
        localVideoPoster: 'javascript:alert(1)'
      },
      [videoKetBase.number]: {
        hidden: false,
        skipIfNoVideo: true,
        videoUrl: '/assets/video-ket.mp4',
        autoAdvanceOnEnd: true
      }
    }
  });
  assert.equal(sanitizedVideo.slides[1]?.hidden, false);
  assert.equal(sanitizedVideo.slides[1]?.videoFit, 'cover');
  assert.equal(sanitizedVideo.slides[1]?.hasLocalVideo, true);
  assert.equal(
    sanitizedVideo.slides[1]?.localVideoPoster,
    'data:image/jpeg;base64,/9j/4AAQSkZJRg=='
  );
  assert.equal(sanitizedVideo.slides[1]?.localVideoMeta?.fileName, 'bintro.mp4/b');
  assert.equal(sanitizedVideo.slides[1]?.localVideoMeta?.durationSec, 36.4);
  assert.equal(sanitizedVideo.slides[2]?.videoFit, undefined);
  assert.equal(sanitizedVideo.slides[2]?.localVideoPoster, undefined);
  assert.equal(sanitizedVideo.slides[videoKetBase.number]?.autoAdvanceOnEnd, true);
  assert.equal(sanitizedVideo.slides[videoKetBase.number]?.hidden, false);
  assert.equal(sanitizedVideo.slides[videoKetBase.number]?.skipIfNoVideo, true);
});

test('thanh-vien -> video-ket -> ket-thuc order, 5 two-person groups (10 members), auto & step modes', () => {
  const tvIdx = SLIDES.findIndex((s) => s.id === 'thanh-vien');
  const videoKetIdx = SLIDES.findIndex((s) => s.id === 'video-ket');
  const ketThucIdx = SLIDES.findIndex((s) => s.id === 'ket-thuc');
  assert.equal(ketThucIdx, SLIDES.length - 1);
  assert.equal(videoKetIdx, ketThucIdx - 1);
  assert.equal(tvIdx, videoKetIdx - 1);

  const tvSlide = SLIDES[tvIdx];
  assert.equal(tvSlide.number, SLIDES.length - 2);
  assert.equal(tvSlide.speakerNotes, '(Giới thiệu thành viên và vai trò trong nhóm)');
  assert.equal(members.length, 5);
  assert.equal(members.reduce((sum, g) => sum + g.people.length, 0), 10);
  assert.equal(members.revealMode, 'auto');
  assert.deepEqual(members[0].people, ['Chấn Nguyên', 'Đăng Khôi']);
  assert.equal(members[0].role, 'Bản chất của vấn đề');
  assert.equal(members[4].extraRoles?.['Minh Duy'], 'Thiết kế slide');

  // Step mode dynamically sets stepsCount & stepPreviews
  const stepBase = {
    ...tvSlide,
    members: Object.assign([...members], { revealMode: 'step' as const })
  };
  const mergedStep = mergeSlideWithOverride(stepBase, {
    members: [
      {
        id: 'tv-1',
        people: ['<b>An</b>', 'Bình'],
        role: 'Bản chất của vấn đề',
        slotIds: ['slide_member_1', 'slide_member_2']
      },
      {
        id: 'tv-2',
        people: ['Chi', 'Dũng'],
        role: 'Định hướng hành động',
        slotIds: ['slide_member_3', 'slide_member_4']
      }
    ]
  });
  assert.equal(mergedStep.stepsCount, 2);
  assert.equal(mergedStep.stepPreviews.length, 2);

  const sanitizedMembers = sanitizePresentationOverrides({
    version: 1,
    slides: {
      [tvSlide.number]: {
        members: [{ id: 'tv-1', people: ['<script>An</script>', 'Bình'], role: 'Trưởng nhóm' }]
      }
    }
  });
  assert.equal(sanitizedMembers.slides[tvSlide.number]?.members?.[0]?.people[0].includes('<'), false);

  for (let i = 1; i <= 12; i++) {
    assert.ok(ALLOWED_ASSET_SLOTS.includes(`slide_member_${i}` as (typeof ALLOWED_ASSET_SLOTS)[number]));
  }
});

test('buildPresentationPptx generates a valid OOXML .pptx buffer matching visible slides, QR code, images, and survey data', async () => {
  const TINY_PNG_DATA_URL =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

  const r1Fake = generateRehearsalResponses(1, 8, 1000);
  const r2Fake = generateRehearsalResponses(2, 8, 2000);
  const expectedVisibleCount = getVisibleSlides(SLIDES, 'present').length;
  const { pptx, slideCount, fileName } = await buildPresentationPptx({
    live: {
      publicUrl: 'https://nguvan12.example.com',
      groupName: 'Nhóm 1 · 12A1',
      classSize: 40,
      rehearsalMode: true
    },
    responses: [...r1Fake, ...r2Fake],
    assets: {
      slide1_hero: { slotId: 'slide1_hero', dataUrl: TINY_PNG_DATA_URL, caption: 'Nguồn test', updatedAt: 1 },
      slide9_main: { slotId: 'slide9_main', dataUrl: TINY_PNG_DATA_URL, caption: '', updatedAt: 2 },
      slide_member_1: { slotId: 'slide_member_1', dataUrl: TINY_PNG_DATA_URL, caption: '', updatedAt: 3 }
    }
  });

  assert.equal(slideCount, expectedVisibleCount);
  assert.ok(fileName.endsWith('.pptx'));

  const output = await pptx.write({ outputType: 'uint8array' });
  const bytes = output instanceof Uint8Array ? output : new Uint8Array(output as ArrayBuffer);
  // Valid ZIP signature "PK\x03\x04"
  assert.equal(bytes[0], 0x50);
  assert.equal(bytes[1], 0x4b);
  assert.equal(bytes[2], 0x03);
  assert.equal(bytes[3], 0x04);
  assert.ok(bytes.byteLength > 10_000);

  // Verify OOXML slide entries appear in the central directory
  const rawAscii = Buffer.from(bytes).toString('latin1');
  for (let i = 1; i <= expectedVisibleCount; i++) {
    assert.ok(rawAscii.includes(`ppt/slides/slide${i}.xml`), `Missing ppt/slides/slide${i}.xml`);
  }

  // Enabling skipIfNoVideo on empty video-ket exports SLIDES.length - 1 slides; populating it exports all SLIDES.length slides
  const videoKetNum = SLIDES.find((s) => s.id === 'video-ket')!.number;
  const skippedEmptyVideo = await buildPresentationPptx({
    overrides: {
      version: 1,
      updatedAtMs: 1,
      slides: {
        [videoKetNum]: { skipIfNoVideo: true }
      }
    }
  });
  assert.equal(skippedEmptyVideo.slideCount, SLIDES.length - 1);

  const withClosingVideo = await buildPresentationPptx({
    overrides: {
      version: 1,
      updatedAtMs: 1,
      slides: {
        [videoKetNum]: { hidden: false, videoUrl: '/assets/video-ket.mp4' }
      }
    }
  });
  assert.equal(withClosingVideo.slideCount, SLIDES.length);
});





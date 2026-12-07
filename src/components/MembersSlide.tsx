import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { BronzeDrumHero, Decor, DecorSpaceStrip } from './Decor';
import { BookPhotoFrame } from './ImageSlot';
import {
  getMemberPersonSlotId,
  getTotalMembersCount,
  members as defaultMembers
} from '../content/slides';
import { MOTION_TOKENS } from '../styles/motionTokens';
import type {
  FormattedFieldValue,
  ImageAssetRecord,
  ImageTransform,
  SelectedEditorElement,
  SharedAssetSlotId,
  SlideDefinition,
  SlideOverridePatch,
  TeamMemberItem
} from '../types/survey';

const EASE_OUT = MOTION_TOKENS.ease;
const AVATAR_SIZE = 120;
const RING_BOX = 126;
const RING_RADIUS = 60;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export interface MembersSlideProps {
  def: SlideDefinition;
  slidePatch?: SlideOverridePatch;
  assets: Partial<Record<SharedAssetSlotId, ImageAssetRecord>>;
  step: number;
  viewerRole: 'projector' | 'console' | 'viewer';
  viewerStepByStep?: boolean;
  isEditing: boolean;
  isActiveSlide: boolean;
  reduceMotion: boolean;
  selectedImageSlot?: SharedAssetSlotId | null;
  titleMaxLen: number;
  subtitleMaxLen: number;
  renderEditable: (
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
  commitField: (
    field: keyof SlideOverridePatch,
    plainText: string,
    nextFmt: FormattedFieldValue,
    fmtKey?: string
  ) => void;
  onUpdateOverride?: (slideNumber: number, patch: Partial<SlideOverridePatch>) => void;
  onSelectImageSlot?: (slotId: SharedAssetSlotId | null) => void;
  onSelectElement?: (el: SelectedEditorElement) => void;
  onSaveAssetOverride?: (
    slotId: SharedAssetSlotId,
    dataUrl: string,
    caption: string,
    transform?: ImageTransform
  ) => Promise<void> | void;
  onUpdateCaptionOverride?: (slotId: SharedAssetSlotId, caption: string) => Promise<void> | void;
  onUpdateTransformOverride?: (
    slotId: SharedAssetSlotId,
    transform: ImageTransform
  ) => Promise<void> | void;
  onDeleteAssetOverride?: (slotId: SharedAssetSlotId) => Promise<void> | void;
}

function extractInitial(rawName: string): string {
  const cleaned = rawName
    .replace(/[\[\]"'“”‘’()]/g, ' ')
    .trim();
  if (!cleaned) return 'T';
  const match = cleaned.match(/[A-Za-zÀ-ỹĐđ0-9]/);
  return match ? match[0].toUpperCase() : cleaned.charAt(0).toUpperCase();
}

function getRowGeometry(count: number): {
  cardWidth: number;
  gapX: number;
} {
  const gapX = 36;
  if (count === 5) {
    return { cardWidth: 323, gapX };
  }
  const safeCount = Math.max(1, count);
  const available = 1760 - gapX * (safeCount - 1);
  return {
    cardWidth: Math.min(380, Math.max(240, Math.floor(available / safeCount))),
    gapX
  };
}

type RibbonTone = 'crimson' | 'jade' | 'gold';

const RIBBON_TONES: RibbonTone[] = ['crimson', 'jade', 'gold'];

export const MembersSlide: React.FC<MembersSlideProps> = ({
  def,
  slidePatch,
  assets,
  step,
  viewerRole,
  viewerStepByStep = false,
  isEditing,
  isActiveSlide,
  reduceMotion,
  selectedImageSlot,
  titleMaxLen,
  subtitleMaxLen,
  renderEditable,
  commitField,
  onUpdateOverride,
  onSelectImageSlot,
  onSelectElement,
  onSaveAssetOverride,
  onUpdateCaptionOverride,
  onUpdateTransformOverride,
  onDeleteAssetOverride
}) => {
  const membersList: TeamMemberItem[] = def.members ?? defaultMembers;
  const revealMode = def.members?.revealMode ?? defaultMembers.revealMode ?? 'auto';
  const isProjector = viewerRole === 'projector' || (viewerRole === 'viewer' && viewerStepByStep);
  const ambientActive = Boolean(
    !reduceMotion && isActiveSlide && !isEditing && viewerRole === 'projector'
  );
  const animateChoreo = Boolean(!reduceMotion && isProjector);

  const staggerMs = def.effects?.staggerMs ?? 450;
  const staggerSec = staggerMs / 1000;

  // Gentle post-reveal floating starts once cards have finished entering
  const [autoRevealSettled, setAutoRevealSettled] = useState(!animateChoreo);
  useEffect(() => {
    if (!animateChoreo || !isActiveSlide) {
      setAutoRevealSettled(!animateChoreo);
      return undefined;
    }
    if (revealMode === 'step') {
      setAutoRevealSettled(true);
      return undefined;
    }
    setAutoRevealSettled(false);
    const totalMs = 160 + Math.max(0, membersList.length - 1) * staggerMs + 680;
    const timerId = window.setTimeout(() => setAutoRevealSettled(true), totalMs);
    return () => window.clearTimeout(timerId);
  }, [animateChoreo, isActiveSlide, revealMode, membersList.length, staggerMs]);

  const { cardWidth, gapX } = useMemo(
    () => getRowGeometry(membersList.length),
    [membersList.length]
  );

  const totalPeopleCount = useMemo(
    () => getTotalMembersCount(membersList),
    [membersList]
  );

  const commitGroupPersonName = (
    groupIdx: number,
    personIdx: number,
    plainText: string,
    nextFmt: FormattedFieldValue
  ) => {
    const group = membersList[groupIdx];
    if (!group) return;
    const oldName = group.people[personIdx];
    const nextPeople = group.people.map((p, i) => (i === personIdx ? plainText : p));

    let nextExtraRoles = group.extraRoles;
    if (group.extraRoles && oldName && oldName in group.extraRoles && oldName !== plainText) {
      const { [oldName]: movedVal, ...rest } = group.extraRoles;
      nextExtraRoles = plainText ? { ...rest, [plainText]: movedVal } : rest;
    }

    const updatedMembers = membersList.map((m, i) =>
      i === groupIdx
        ? {
            ...m,
            people: nextPeople,
            ...(nextExtraRoles ? { extraRoles: nextExtraRoles } : {})
          }
        : m
    );
    const groupId = group.id ?? `tv-${groupIdx + 1}`;
    const nextFormattedMap = {
      ...(slidePatch?.formatted ?? {}),
      [`member:${groupId}:person:${personIdx}`]: nextFmt
    };
    onUpdateOverride?.(def.number, {
      members: updatedMembers,
      formatted: nextFormattedMap
    });
  };

  const commitGroupRole = (
    groupIdx: number,
    plainText: string,
    nextFmt: FormattedFieldValue
  ) => {
    const group = membersList[groupIdx];
    if (!group) return;
    const updatedMembers = membersList.map((m, i) =>
      i === groupIdx ? { ...m, role: plainText } : m
    );
    const groupId = group.id ?? `tv-${groupIdx + 1}`;
    const nextFormattedMap = {
      ...(slidePatch?.formatted ?? {}),
      [`member:${groupId}:role`]: nextFmt
    };
    onUpdateOverride?.(def.number, {
      members: updatedMembers,
      formatted: nextFormattedMap
    });
  };

  const defaultSubtitle = `Nhóm 1 · ${totalPeopleCount} thành viên`;
  const resolvedSubtitle = def.subtitle?.trim() ? def.subtitle : defaultSubtitle;

  return (
    <div
      data-testid="members-slide"
      className="relative h-full w-full overflow-hidden bg-[#F6EEDC] text-[#1F1A17]"
    >
      {/* 1. Background giant bronze drum (7% opacity, slow spin) */}
      <div
        className="pointer-events-none absolute top-1/2 left-1/2 z-0 -translate-x-1/2 -translate-y-1/2 opacity-[0.07]"
        aria-hidden="true"
      >
        <BronzeDrumHero
          className="h-[1180px] w-[1180px]"
          spin={!reduceMotion}
          spinDurationSec={120}
          pauseSpin={!ambientActive}
        />
      </div>

      {/* 2. Corner red lotuses at bottom left & bottom right */}
      <div
        className="pointer-events-none absolute bottom-[18px] left-[28px] z-10 opacity-85"
        aria-hidden="true"
      >
        <Decor id="hoaSenDo" className="h-[88px]" />
      </div>
      <div
        className="pointer-events-none absolute right-[28px] bottom-[18px] z-10 scale-x-[-1] opacity-85"
        aria-hidden="true"
      >
        <Decor id="hoaSenDo" className="h-[88px]" />
      </div>

      {/* 3. Foreground content stage (80px horizontal margins) */}
      <div className="relative z-20 flex h-full w-full flex-col px-[80px] pt-[20px] pb-[48px]">
        {/* Đông Sơn top border */}
        <DecorSpaceStrip
          id="dongSon4"
          color="#C8963E"
          className="h-[36px] w-full shrink-0 opacity-80"
        />

        {/* Header: 84px bold serif title + 40px subtitle */}
        <motion.header
          initial={animateChoreo ? { opacity: 0, y: 18 } : reduceMotion ? { opacity: 0 } : false}
          animate={{ opacity: 1, y: 0 }}
          transition={
            reduceMotion
              ? { duration: MOTION_TOKENS.duration.reduced }
              : { duration: 0.34, ease: EASE_OUT }
          }
          className="mt-2 shrink-0 text-center"
        >
          <h1 className="font-display text-[84px] leading-[1.04] font-extrabold tracking-tight text-[#1F1A17]">
            {renderEditable(
              'title',
              def.title,
              titleMaxLen,
              (p, f) => commitField('title', p, f),
              { ariaLabel: 'Tiêu đề slide thành viên' }
            )}
          </h1>
          <div className="mt-1.5 text-[40px] leading-[1.14] font-bold text-[#7C2D12]">
            {renderEditable(
              'subtitle',
              resolvedSubtitle,
              subtitleMaxLen,
              (p, f) => commitField('subtitle', p, f),
              { singleLine: true, ariaLabel: 'Phụ đề nhóm thành viên' }
            )}
          </div>
        </motion.header>

        {/* Single horizontal row of 5 group cards with alternating 0 / +24px stagger */}
        <div className="mt-4 flex min-h-0 flex-1 items-center justify-center">
          <div
            style={{ gap: gapX }}
            className="flex w-full items-start justify-center"
          >
            {membersList.map((group, idx) => {
              const groupId = group.id ?? `tv-${idx + 1}`;
              const ribbonTone = RIBBON_TONES[idx % RIBBON_TONES.length];
              const waveOffsetPx = idx % 2 === 1 ? 24 : 0;

              const isRevealed =
                revealMode === 'step'
                  ? isEditing || (viewerRole === 'viewer' && !viewerStepByStep)
                    ? true
                    : step >= idx + 1
                  : true;

              const cardDelaySec =
                !animateChoreo || !isRevealed
                  ? 0
                  : revealMode === 'auto'
                    ? 0.16 + idx * staggerSec
                    : 0;

              const floatDurationSec = 5.4 + (idx % 5) * 0.42;
              const floatDelaySec = -((idx * 1.1) % 5);
              const canFloat = Boolean(
                isRevealed &&
                  !reduceMotion &&
                  !isEditing &&
                  (revealMode === 'step' || autoRevealSettled)
              );

              const ribbonBaseCls =
                ribbonTone === 'crimson'
                  ? 'bg-[#B3261E] border-[#8E1B14]'
                  : ribbonTone === 'jade'
                    ? 'bg-[#2F6F6B] border-[#21514E]'
                    : 'border-[#C8963E]';

              return (
                <div
                  key={groupId}
                  data-testid={`member-card-${idx + 1}`}
                  style={{
                    width: cardWidth,
                    marginTop: waveOffsetPx,
                    ...(canFloat
                      ? {
                          animationDuration: `${floatDurationSec}s`,
                          animationDelay: `${floatDelaySec}s`,
                          animationPlayState: ambientActive ? 'running' : 'paused'
                        }
                      : undefined)
                  }}
                  className={canFloat ? 'animate-member-float' : ''}
                >
                  <motion.article
                    data-overflow-guard="true"
                    initial={
                      animateChoreo
                        ? isRevealed
                          ? { opacity: 0, y: 40, scale: 0.9 }
                          : { opacity: 0.2, y: 0, scale: 0.96 }
                        : reduceMotion
                          ? { opacity: 0 }
                          : false
                    }
                    animate={
                      isRevealed
                        ? { opacity: 1, y: 0, scale: 1 }
                        : { opacity: 0.2, y: 0, scale: 0.96 }
                    }
                    transition={
                      reduceMotion
                        ? { duration: MOTION_TOKENS.duration.reduced }
                        : {
                            duration: 0.44,
                            delay: cardDelaySec,
                            ease: EASE_OUT
                          }
                    }
                    style={{
                      minHeight: 560,
                      willChange: animateChoreo ? 'transform, opacity' : undefined
                    }}
                    className="relative flex flex-col items-center justify-between rounded-[24px] border border-[#C8963E]/75 bg-[#FBF8F1]/88 px-3 py-5 text-center shadow-[0_12px_30px_rgba(31,26,23,0.08)] backdrop-blur-[2px]"
                  >
                    {/* One-shot shimmer sweep confined inside rounded card */}
                    {animateChoreo && isRevealed && (
                      <div
                        className="pointer-events-none absolute inset-0 overflow-hidden rounded-[24px]"
                        aria-hidden="true"
                      >
                        <motion.span
                          key={`shimmer-${idx}-${isRevealed ? 'on' : 'off'}`}
                          initial={{ x: '-130%', opacity: 0 }}
                          animate={{ x: '230%', opacity: [0, 0.72, 0] }}
                          transition={{
                            duration: 0.75,
                            delay: cardDelaySec + 0.16,
                            ease: 'easeInOut'
                          }}
                          className="absolute inset-y-0 left-0 w-24 -skew-x-12 bg-gradient-to-r from-transparent via-[#FFFDF7]/75 to-transparent"
                        />
                      </div>
                    )}

                    {/* Top section: (1) Two 120px overlapping circular portraits + (2) Two stacked names */}
                    <div className="relative z-10 flex w-full flex-col items-center">
                      {/* Dual overlapping circular portraits (120px each, 12px overlap) */}
                      <div className="flex items-center justify-center pt-1">
                        {group.people.map((personName, pIdx) => {
                          const slotId = getMemberPersonSlotId(group, idx, pIdx);
                          const asset = assets[slotId];
                          const flatIndex = idx * 2 + pIdx;
                          return (
                            <div
                              key={`${groupId}-avatar-${pIdx}`}
                              style={{
                                width: AVATAR_SIZE,
                                height: AVATAR_SIZE,
                                marginLeft: pIdx > 0 ? -12 : 0,
                                zIndex: pIdx === 0 ? 10 : 20
                              }}
                              className="relative shrink-0 rounded-full ring-2 ring-[#FBF8F1]"
                            >
                              {/* 600ms bronze-gold SVG ring draw */}
                              <svg
                                viewBox={`0 0 ${RING_BOX} ${RING_BOX}`}
                                className="pointer-events-none absolute -inset-[3px] h-[126px] w-[126px] -rotate-90"
                                aria-hidden="true"
                              >
                                <circle
                                  cx={RING_BOX / 2}
                                  cy={RING_BOX / 2}
                                  r={RING_RADIUS}
                                  fill="none"
                                  stroke="#C8963E"
                                  strokeOpacity="0.24"
                                  strokeWidth="2.5"
                                />
                                <motion.circle
                                  cx={RING_BOX / 2}
                                  cy={RING_BOX / 2}
                                  r={RING_RADIUS}
                                  fill="none"
                                  stroke="#C8963E"
                                  strokeWidth="3.2"
                                  strokeLinecap="round"
                                  strokeDasharray={RING_CIRCUMFERENCE}
                                  initial={
                                    animateChoreo
                                      ? { strokeDashoffset: RING_CIRCUMFERENCE }
                                      : { strokeDashoffset: isRevealed ? 0 : RING_CIRCUMFERENCE }
                                  }
                                  animate={{
                                    strokeDashoffset: isRevealed ? 0 : RING_CIRCUMFERENCE
                                  }}
                                  transition={
                                    reduceMotion
                                      ? { duration: MOTION_TOKENS.duration.reduced }
                                      : {
                                          duration: 0.6,
                                          delay: cardDelaySec + 0.08 + pIdx * 0.06,
                                          ease: EASE_OUT
                                        }
                                  }
                                />
                              </svg>

                              <div className="h-[120px] w-[120px] shrink-0">
                                <BookPhotoFrame
                                  slotId={slotId}
                                  asset={asset}
                                  altFallback={`${personName} – ${group.role}`}
                                  circleAvatar={true}
                                  fallbackInitial={extractInitial(personName)}
                                  hideCaptionBar={true}
                                  variant="clean"
                                  tiltDeg={0}
                                  editMode={isEditing}
                                  selected={selectedImageSlot === slotId}
                                  onSelectSlot={(sid) => {
                                    onSelectImageSlot?.(sid);
                                    onSelectElement?.({
                                      kind: 'image',
                                      slotId: sid,
                                      frameIndex: flatIndex
                                    });
                                  }}
                                  onSaveAssetOverride={onSaveAssetOverride}
                                  onUpdateCaptionOverride={onUpdateCaptionOverride}
                                  onUpdateTransformOverride={onUpdateTransformOverride}
                                  onDeleteAssetOverride={onDeleteAssetOverride}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Two names stacked vertically, 34px bold, centered, zero clipping */}
                      <motion.div
                        initial={animateChoreo && isRevealed ? { opacity: 0, y: 8 } : false}
                        animate={{ opacity: isRevealed ? 1 : 0.4, y: 0 }}
                        transition={
                          reduceMotion
                            ? { duration: MOTION_TOKENS.duration.reduced }
                            : {
                                duration: 0.3,
                                delay: cardDelaySec + 0.14,
                                ease: EASE_OUT
                              }
                        }
                        className="mt-4 flex w-full flex-col items-center gap-1.5"
                      >
                        {group.people.map((personName, pIdx) => {
                          const extraRoleLabel = group.extraRoles?.[personName];
                          return (
                            <div
                              key={`${groupId}-person-${pIdx}`}
                              className="flex w-full flex-col items-center"
                            >
                              <div className="w-full text-center text-[34px] leading-[1.15] font-extrabold text-[#1F1A17] break-words">
                                {renderEditable(
                                  `member:${groupId}:person:${pIdx}`,
                                  personName,
                                  80,
                                  (p, f) => commitGroupPersonName(idx, pIdx, p, f),
                                  {
                                    ariaLabel: `Tên thành viên ${pIdx + 1} nhóm ${idx + 1}`
                                  }
                                )}
                              </div>
                              {extraRoleLabel && (
                                <span
                                  data-testid={`extra-role-${groupId}-${pIdx}`}
                                  className="mt-1 inline-flex items-center justify-center rounded-full border border-[#C8963E] bg-[#FFFDF7]/95 px-3 py-0.5 text-[26px] leading-[1.15] font-bold text-[#855814] shadow-xs"
                                >
                                  {extraRoleLabel}
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </motion.div>
                    </div>

                    {/* (3) Rounded role ribbon: 28px, wraps up to 4 lines, wipes left->right */}
                    <div className="relative z-10 mt-3 flex w-full justify-center">
                      <div className="relative inline-flex w-full items-center justify-center overflow-hidden rounded-[20px] px-3.5 py-2.5 shadow-sm">
                        <motion.span
                          aria-hidden="true"
                          initial={animateChoreo && isRevealed ? { scaleX: 0 } : false}
                          animate={{ scaleX: isRevealed ? 1 : 0.25 }}
                          transition={
                            reduceMotion
                              ? { duration: MOTION_TOKENS.duration.reduced }
                              : {
                                  duration: 0.36,
                                  delay: cardDelaySec + 0.22,
                                  ease: EASE_OUT
                                }
                          }
                          style={{
                            transformOrigin: 'left center',
                            ...(ribbonTone === 'gold'
                              ? {
                                  background:
                                    'linear-gradient(135deg, #98691C 0%, #7C5210 100%)'
                                }
                              : undefined)
                          }}
                          className={`absolute inset-0 rounded-[20px] border ${ribbonBaseCls}`}
                        />
                        <motion.span
                          initial={animateChoreo && isRevealed ? { opacity: 0 } : false}
                          animate={{ opacity: isRevealed ? 1 : 0 }}
                          transition={
                            reduceMotion
                              ? { duration: MOTION_TOKENS.duration.reduced }
                              : {
                                  duration: 0.26,
                                  delay: cardDelaySec + 0.28,
                                  ease: EASE_OUT
                                }
                          }
                          className="relative z-10 w-full text-center text-[28px] leading-[1.2] font-bold text-[#FFFDF7] break-words"
                        >
                          {renderEditable(
                            `member:${groupId}:role`,
                            group.role,
                            180,
                            (p, f) => commitGroupRole(idx, p, f),
                            { dark: true, ariaLabel: `Vai trò nhóm ${idx + 1}` }
                          )}
                        </motion.span>
                      </div>
                    </div>
                  </motion.article>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};

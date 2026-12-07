import type {
  ImageLayoutPresetConfig,
  ImageLayoutPresetId,
  SharedAssetSlotId,
  SlideCustomImageLayoutConfig,
  SlideDefinition,
  SlideId,
  SlidePairTransitionConfig,
  TeamMemberItem,
  TeamMembersCollection
} from '../types/survey';

export const SURVEY_COUNT_SCALE_CONFIG = {
  minSize: 120,
  maxSize: 280,
  minCount: 0,
  maxCount: 40,
  bounceScale: 1.12,
  bounceDurationMs: 200
} as const;

export const SURVEY_DURATION_MS = 150_000;
export const SURVEY_GRACE_MS = 15_000;

/**
 * Tọa độ & kích thước chuẩn (1920×1080, lề 80px, vùng nội dung 1760×760)
 * cho bố cục ảnh tích hợp của Liên hệ, Bệ phóng, Lực cản, Định hướng hành động (tra cứu theo SlideId).
 */
export const IMAGE_LAYOUTS_BY_ID: Partial<Record<SlideId, SlideCustomImageLayoutConfig>> = {
  'lien-he': {
    slide: 3,
    slideId: 'lien-he',
    canvasWidth: 1920,
    canvasHeight: 1080,
    marginX: 80,
    contentWidth: 1760,
    contentHeight: 760,
    gridWidth: 1210,
    cardWidth: 589,
    cardHeight: 364,
    imageColWidth: 518,
    gapX: 32,
    gapY: 32,
    frames: [
      {
        slotId: 'slide2_main',
        x: 1242,
        y: 0,
        width: 518,
        height: 364,
        alignedRow: 0,
        badgeText: 'Minh họa',
        badgeTone: 'jade',
        revealStep: 2
      },
      {
        slotId: 'slide2_f2',
        x: 1242,
        y: 396,
        width: 518,
        height: 364,
        alignedRow: 1,
        badgeText: 'Minh họa',
        badgeTone: 'crimson',
        revealStep: 4
      }
    ]
  },
  'be-phong': {
    slide: 5,
    slideId: 'be-phong',
    canvasWidth: 1920,
    canvasHeight: 1080,
    marginX: 80,
    contentWidth: 1760,
    contentHeight: 760,
    columns: 3,
    colWidth: 560,
    gapX: 40,
    gapY: 18,
    frames: [
      {
        slotId: 'slide6_main',
        colIndex: 0,
        x: 0,
        y: 0,
        width: 560,
        height: 340,
        badgeText: 'Minh họa',
        badgeTone: 'jade',
        revealStep: 1
      },
      {
        slotId: 'slide6_f2',
        colIndex: 1,
        x: 600,
        y: 0,
        width: 560,
        height: 340,
        badgeText: 'Minh họa',
        badgeTone: 'jade',
        revealStep: 2
      },
      {
        slotId: 'slide6_f3',
        colIndex: 2,
        x: 1200,
        y: 0,
        width: 560,
        height: 340,
        badgeText: 'Minh họa',
        badgeTone: 'jade',
        revealStep: 3
      }
    ]
  },
  'luc-can': {
    slide: 6,
    slideId: 'luc-can',
    canvasWidth: 1920,
    canvasHeight: 1080,
    marginX: 80,
    contentWidth: 1760,
    contentHeight: 760,
    columns: 3,
    colWidth: 560,
    gapX: 40,
    gapY: 32,
    frames: [
      {
        slotId: 'slide7_main',
        colIndex: 0,
        x: 0,
        y: 412,
        width: 560,
        height: 300,
        badgeText: 'Minh chứng',
        badgeTone: 'crimson',
        revealStep: 1
      },
      {
        slotId: 'slide7_f2',
        colIndex: 1,
        x: 600,
        y: 412,
        width: 560,
        height: 300,
        badgeText: 'Minh chứng',
        badgeTone: 'crimson',
        revealStep: 2
      },
      {
        slotId: 'slide7_f3',
        colIndex: 2,
        x: 1200,
        y: 412,
        width: 560,
        height: 300,
        badgeText: 'Minh chứng',
        badgeTone: 'crimson',
        revealStep: 3
      }
    ]
  },
  'dinh-huong': {
    slide: 7,
    slideId: 'dinh-huong',
    canvasWidth: 1920,
    canvasHeight: 1080,
    marginX: 80,
    contentWidth: 1760,
    contentHeight: 760,
    columns: 2,
    colWidth: 840,
    gapX: 80,
    gapY: 16,
    frames: [
      {
        slotId: 'slide8_main',
        colIndex: 0,
        x: 0,
        y: 0,
        width: 840,
        height: 400,
        minHeight: 360,
        badgeText: 'Minh họa',
        badgeTone: 'jade',
        revealStep: 1
      },
      {
        slotId: 'slide8_f2',
        colIndex: 1,
        x: 920,
        y: 0,
        width: 840,
        height: 400,
        minHeight: 360,
        badgeText: 'Minh họa',
        badgeTone: 'crimson',
        revealStep: 2
      }
    ]
  }
};

/**
 * Danh sách slot ảnh chính cho các slide có khung ảnh mặc định.
 */
export const CORE_ASSET_SLOTS: SharedAssetSlotId[] = [
  'slide1_hero',
  'slide2_main',
  'slide3_main',
  'slide6_main',
  'slide7_main',
  'slide8_main',
  'slide9_main',
  'slide10_main',
  'slide12_main'
];

/**
 * Toàn bộ slot ảnh hợp lệ cho các khung đơn và bố cục đa khung (tối đa 4 khung/slide, 12 slide).
 */
export const ALLOWED_ASSET_SLOTS: SharedAssetSlotId[] = [
  'slide1_hero', 'slide1_f2', 'slide1_f3', 'slide1_f4',
  'slide2_main', 'slide2_f2', 'slide2_f3', 'slide2_f4',
  'slide3_main', 'slide3_f2', 'slide3_f3', 'slide3_f4',
  'slide4_main',
  'slide5_main', 'slide5_f2', 'slide5_f3', 'slide5_f4',
  'slide6_main', 'slide6_f2', 'slide6_f3', 'slide6_f4',
  'slide7_main', 'slide7_f2', 'slide7_f3', 'slide7_f4',
  'slide8_main', 'slide8_f2', 'slide8_f3', 'slide8_f4',
  'slide9_main', 'slide9_f2', 'slide9_f3', 'slide9_f4',
  'slide10_main', 'slide10_f2', 'slide10_f3', 'slide10_f4',
  'slide11_main', 'slide11_f2', 'slide11_f3', 'slide11_f4',
  'slide12_main', 'slide12_f2', 'slide12_f3', 'slide12_f4',
  'slide_member_1', 'slide_member_2', 'slide_member_3', 'slide_member_4',
  'slide_member_5', 'slide_member_6', 'slide_member_7', 'slide_member_8',
  'slide_member_9', 'slide_member_10', 'slide_member_11', 'slide_member_12'
];

export const MEMBER_ASSET_SLOTS: SharedAssetSlotId[] = [
  'slide_member_1',
  'slide_member_2',
  'slide_member_3',
  'slide_member_4',
  'slide_member_5',
  'slide_member_6',
  'slide_member_7',
  'slide_member_8',
  'slide_member_9',
  'slide_member_10',
  'slide_member_11',
  'slide_member_12'
];

/**
 * DANH SÁCH THÀNH VIÊN — 5 NHÓM (mỗi nhóm 2 người + 1 vai trò chung, thứ tự trái → phải).
 * Có thể đổi `members.revealMode` giữa `'auto'` (tự động lần lượt ~2,5 giây) và `'step'` (bấm ▶ Sau từng nhóm).
 */
const DEFAULT_MEMBERS_LIST: TeamMemberItem[] = [
  {
    id: 'tv-1',
    people: ['Chấn Nguyên', 'Đăng Khôi'],
    role: 'Bản chất của vấn đề',
    roleFull: '',
    slotIds: ['slide_member_1', 'slide_member_2']
  },
  {
    id: 'tv-2',
    people: ['Bảo Kha', 'Tuấn Anh'],
    role: 'Vấn đề liên quan đến đời sống giới trẻ',
    roleFull: '',
    slotIds: ['slide_member_3', 'slide_member_4']
  },
  {
    id: 'tv-3',
    people: ['Thanh Nhàn', 'Nhựt'],
    role: 'Các khía cạnh của vấn đề: lực cản và bệ phóng',
    roleFull: '',
    slotIds: ['slide_member_5', 'slide_member_6']
  },
  {
    id: 'tv-4',
    people: ['Quốc Thiện', 'Luân Phạm'],
    role: 'Định hướng hành động & ý nghĩa của vấn đề',
    roleFull: '',
    slotIds: ['slide_member_7', 'slide_member_8']
  },
  {
    id: 'tv-5',
    people: ['Minh Duy', 'Thế Anh'],
    role: 'Thu thập, kiểm chứng số liệu, sự kiện, nhân vật tiêu biểu',
    roleFull: '',
    extraRoles: { 'Minh Duy': 'Thiết kế slide' },
    slotIds: ['slide_member_9', 'slide_member_10']
  }
];

export const members: TeamMembersCollection = Object.assign(DEFAULT_MEMBERS_LIST, {
  revealMode: 'auto' as 'auto' | 'step'
});

export function getTotalMembersCount(list: TeamMemberItem[] = members): number {
  return list.reduce((sum, item) => sum + (Array.isArray(item.people) ? item.people.length : 0), 0);
}

export function getMemberPersonSlotId(
  group: TeamMemberItem,
  groupIndex: number,
  personIndex: number
): SharedAssetSlotId {
  const flatIdx = groupIndex * 2 + personIndex;
  return group.slotIds?.[personIndex] ?? MEMBER_ASSET_SLOTS[flatIdx] ?? 'slide_member_12';
}

export function getMemberSlotId(member: TeamMemberItem, index: number): SharedAssetSlotId {
  return getMemberPersonSlotId(member, Math.floor(index / 2), index % 2);
}

export const EXTRA_SLIDE_SLOT_META_BY_ID: Partial<
  Record<SlideId, { slotId: SharedAssetSlotId; hint: string }>
> = {
  'kq-khao-sat-2': { slotId: 'slide11_main', hint: 'ảnh nền mờ nhẹ không che biểu đồ' }
};

/**
 * Bộ mẫu bố cục ảnh dùng chung (tọa độ % trên khung 16:9).
 * Toàn bộ slide đọc cấu hình từ đây để đồng bộ giữa Trình sửa & Màn Chiếu.
 */
export const IMAGE_LAYOUT_PRESETS: Record<ImageLayoutPresetId, ImageLayoutPresetConfig> = {
  none: {
    id: 'none',
    code: 0,
    label: 'Không ảnh',
    shortLabel: 'Không ảnh',
    description: 'Giữ nguyên bố cục chữ & họa tiết gốc, không hiện khung ảnh.',
    frameCount: 0,
    frameBoxesPct: [],
    defaultRevealEffect: 'float-in'
  },
  'bg-blur': {
    id: 'bg-blur',
    code: 1,
    label: 'Ảnh nền mờ',
    shortLabel: 'Nền mờ',
    description: '1 ảnh tràn nền làm mờ dịu, chỉnh được độ mờ và độ sáng.',
    frameCount: 1,
    frameBoxesPct: [{ x: 0, y: 0, w: 100, h: 100 }],
    defaultRevealEffect: 'float-in'
  },
  'side-large': {
    id: 'side-large',
    code: 2,
    label: 'Ảnh lớn bên cạnh',
    shortLabel: 'Ảnh cạnh',
    description: '1 ảnh lớn bên trái hoặc phải nội dung.',
    frameCount: 1,
    frameBoxesPct: [{ x: 60, y: 14, w: 35, h: 72 }],
    defaultRevealEffect: 'wipe'
  },
  'strip-3': {
    id: 'strip-3',
    code: 3,
    label: 'Dải 3 ảnh',
    shortLabel: 'Dải 3 ảnh',
    description: '3 khung ảnh đặt ngang gọn dưới nội dung chính.',
    frameCount: 3,
    frameBoxesPct: [
      { x: 5, y: 66, w: 28, h: 22 },
      { x: 36, y: 66, w: 28, h: 22 },
      { x: 67, y: 66, w: 28, h: 22 }
    ],
    defaultRevealEffect: 'float-in'
  },
  'grid-2x2': {
    id: 'grid-2x2',
    code: 4,
    label: 'Lưới 2×2',
    shortLabel: 'Lưới 2×2',
    description: 'Tối đa 4 ảnh xếp lưới 2×2 kèm chú thích nguồn ảnh.',
    frameCount: 4,
    frameBoxesPct: [
      { x: 58, y: 16, w: 18, h: 33 },
      { x: 78, y: 16, w: 18, h: 33 },
      { x: 58, y: 53, w: 18, h: 33 },
      { x: 78, y: 53, w: 18, h: 33 }
    ],
    defaultRevealEffect: 'zoom-pop'
  },
  'photo-quote': {
    id: 'photo-quote',
    code: 5,
    label: 'Ảnh + trích dẫn lớn',
    shortLabel: 'Ảnh + Trích dẫn',
    description: '1 ảnh nổi bật kèm khung chú thích / trích dẫn khổ lớn.',
    frameCount: 1,
    frameBoxesPct: [{ x: 58, y: 16, w: 37, h: 52 }],
    defaultRevealEffect: 'float-in'
  },
  carousel: {
    id: 'carousel',
    code: 6,
    label: 'Phim lật theo bước',
    shortLabel: 'Phim lật',
    description: 'Nhiều ảnh lần lượt lật theo bước hiệu ứng khi bấm Sau ▶.',
    frameCount: 4,
    frameBoxesPct: [
      { x: 60, y: 16, w: 35, h: 68 },
      { x: 60, y: 16, w: 35, h: 68 },
      { x: 60, y: 16, w: 35, h: 68 },
      { x: 60, y: 16, w: 35, h: 68 }
    ],
    defaultRevealEffect: 'zoom-pop'
  }
};

export const IMAGE_LAYOUT_PRESET_LIST: ImageLayoutPresetConfig[] = [
  IMAGE_LAYOUT_PRESETS.none,
  IMAGE_LAYOUT_PRESETS['side-large'],
  IMAGE_LAYOUT_PRESETS['strip-3'],
  IMAGE_LAYOUT_PRESETS['grid-2x2']
];

const ALL_EDITABLE_PRESETS: ImageLayoutPresetId[] = [
  'none',
  'side-large',
  'strip-3',
  'grid-2x2'
];

/**
 * CẤU TRÚC SLIDE — NGỮ VĂN 12 (Slide 1: Mở đầu video; Slide 2: Bìa; ... → Thành viên → Kết)
 */
const DEFAULT_TOTAL_MEMBERS = getTotalMembersCount(members);

export const SLIDES: SlideDefinition[] = [
  {
    id: 'mo-dau',
    hidden: false,
    number: 1,
    shortName: 'Mở đầu',
    partIndex: 0,
    partLabel: 'Mở đầu',
    sealLabel: 'MỞ ĐẦU',
    title: 'Video mở đầu',
    subtitle: 'Tiết Nói và Nghe – Ngữ văn 12 | Nhóm 1',
    videoUrl: '',
    stepsCount: 0,
    stepPreviews: [],
    transitionType: 'morph-cover',
    transitionMode: 'fade-through',
    effects: {
      disabled: false,
      parallax: false,
      speed: 'slow'
    },
    speakerNotes: '(Phát video mở đầu 35–40 giây)',
    verificationNotes: '',
    defaultImageLayout: 'none',
    allowedImageLayouts: ['none'],
    imageFrameSlotIds: [],
    imageLayoutLockedReason: 'Slide mở đầu dành riêng cho video giới thiệu.'
  },
  {
    id: 'bia',
    number: 2,
    shortName: 'Bìa',
    partIndex: 0,
    partLabel: 'Mở đề',
    sealLabel: 'MỞ ĐỀ',
    // Chỉnh chữ slide bìa trực tiếp tại đây: tách tự động quanh “Bệ phóng” hay “Lực cản”
    title:
      'Công nghệ số và mạng xã hội – “Bệ phóng” hay “Lực cản” đối với hành trình gìn giữ bản sắc văn hóa dân tộc của người trẻ?',
    subtitle: 'Tiết Nói và Nghe – Ngữ văn 12 | Nhóm 1',
    videoUrl: '',
    stepsCount: 0,
    stepPreviews: [],
    transitionType: 'morph-cover',
    transitionMode: 'fade-through',
    effects: {
      disabled: false,
      titleWordReveal: true,
      parallax: true,
      speed: 'slow'
    },
    speakerNotes: '',
    verificationNotes: '',
    imageSlot: {
      slotId: 'slide1_hero',
      hint: 'họa tiết trống đồng / hoa văn Việt Nam'
    },
    defaultImageLayout: 'none',
    allowedImageLayouts: ALL_EDITABLE_PRESETS,
    imageFrameSlotIds: ['slide1_hero', 'slide1_f2', 'slide1_f3', 'slide1_f4']
  },
  {
    id: 'lien-he',
    number: 3,
    shortName: 'Đời sống trẻ',
    partIndex: 1,
    partLabel: 'PHẦN 1',
    sealLabel: 'PHẦN 1',
    title: 'Liên hệ đời sống giới trẻ',
    stepsCount: 4,
    stepPreviews: [
      'Học tập',
      'Đời sống',
      'Thách thức',
      'Trách nhiệm'
    ],
    transitionType: 'morph-cover-to-p1',
    transitionMode: 'morph',
    effects: {
      disabled: false,
      revealEffect: 'zoom-pop',
      staggerMs: 100,
      parallax: true,
      speed: 'medium'
    },
    cards: [
      {
        id: 's2-1',
        layoutId: 'card-1',
        title: 'Học tập',
        description: 'Dễ dàng tìm hiểu lịch sử, phong tục, truyền thống dân tộc',
        accent: 'jade'
      },
      {
        id: 's2-2',
        layoutId: 'card-2',
        title: 'Đời sống',
        description: 'Lan tỏa, hiểu hơn về áo dài, ẩm thực, lễ hội, tiếng Việt',
        accent: 'gold'
      },
      {
        id: 's2-3',
        layoutId: 'card-3',
        title: 'Thách thức',
        description:
          'Dùng thiếu chọn lọc dễ chạy theo xu hướng ngoại lai, thiếu kiểm soát, lãng quên giá trị truyền thống',
        accent: 'crimson'
      },
      {
        id: 's2-4',
        layoutId: 'card-4',
        title: 'Trách nhiệm',
        description: 'Người trẻ quyết định tương lai văn hóa dân tộc',
        accent: 'ink'
      }
    ],
    speakerNotes: '',
    verificationNotes: '',
    imageSlot: {
      slotId: 'slide2_main',
      hint: 'người trẻ tìm hiểu văn hóa trên thiết bị số'
    },
    defaultImageLayout: 'grid-2x2',
    allowedImageLayouts: ALL_EDITABLE_PRESETS,
    imageFrameSlotIds: ['slide2_main', 'slide2_f2', 'slide2_f3', 'slide2_f4']
  },
  {
    id: 'khong-gian-so',
    number: 4,
    shortName: 'Không gian số',
    partIndex: 1,
    partLabel: 'PHẦN 1',
    sealLabel: 'PHẦN 1',
    title: 'Mức độ phổ biến của không gian số',
    stepsCount: 3,
    stepPreviews: [
      'Khoảng 78 triệu người dùng Internet (~80% dân số)',
      '~70 triệu danh tính mạng xã hội',
      'Dùng mạng xã hội hơn 2 giờ mỗi ngày'
    ],
    transitionType: 'push-horizontal',
    transitionMode: 'slide-push',
    effects: {
      disabled: false,
      revealEffect: 'count-up',
      staggerMs: 110,
      parallax: true,
      speed: 'medium'
    },
    stats4: [
      { valueText: 'Khoảng 78 triệu', label: 'người dùng Internet (~80% dân số)' },
      { valueText: '~70 triệu', label: 'danh tính mạng xã hội' },
      { valueText: 'hơn 2 giờ/ngày', label: 'Dùng mạng xã hội trung bình' }
    ],
    footnote: 'DataReportal – Digital 2024: Vietnam',
    speakerNotes: '',
    verificationNotes: '',
    imageSlot: {
      slotId: 'slide3_main',
      hint: 'hình ảnh người trẻ sử dụng mạng xã hội'
    },
    defaultImageLayout: 'none',
    allowedImageLayouts: ALL_EDITABLE_PRESETS,
    imageFrameSlotIds: ['slide3_main', 'slide3_f2', 'slide3_f3', 'slide3_f4']
  },
  {
    id: 'be-phong',
    number: 5,
    shortName: 'Bệ phóng',
    partIndex: 3,
    partLabel: 'PHẦN 3a',
    sealLabel: 'PHẦN 3',
    title: 'Mặt "Bệ phóng": Làm mới & lan tỏa bản sắc',
    stepsCount: 3,
    stepPreviews: [
      'Âm nhạc',
      'Trang phục & điện ảnh',
      'Giá trị'
    ],
    transitionType: 'morph-cards',
    transitionMode: 'morph',
    effects: {
      disabled: false,
      revealEffect: 'stagger',
      staggerMs: 100,
      parallax: true,
      speed: 'medium'
    },
    cards: [
      {
        id: 's6-1',
        layoutId: 'card-1',
        title: 'Âm nhạc',
        description:
          'Để Mị nói cho mà nghe (2019), Bắc Bling (2024), Phù Đổng Thiên Vương (2025)',
        accent: 'jade'
      },
      {
        id: 's6-2',
        layoutId: 'card-2',
        title: 'Trang phục & điện ảnh',
        description:
          'Phong trào Việt phục, áo dài; phim lịch sử Đào, phở và piano (2024), Mưa đỏ (2025)',
        accent: 'jade'
      },
      {
        id: 's6-3',
        layoutId: 'card-3',
        title: 'Giá trị',
        description: 'Gần gũi với người trẻ, mở rộng độ lan tỏa văn hóa dân tộc',
        accent: 'jade'
      }
    ],
    speakerNotes: '',
    verificationNotes: '',
    imageSlot: {
      slotId: 'slide6_main',
      hint: 'âm nhạc dân gian đương đại / Việt phục / điện ảnh lịch sử'
    },
    defaultImageLayout: 'strip-3',
    allowedImageLayouts: ALL_EDITABLE_PRESETS,
    imageFrameSlotIds: ['slide6_main', 'slide6_f2', 'slide6_f3', 'slide6_f4']
  },
  {
    id: 'luc-can',
    number: 6,
    shortName: 'Lực cản',
    partIndex: 3,
    partLabel: 'PHẦN 3b',
    sealLabel: 'PHẦN 3',
    title: 'Mặt "Lực cản": Nguy cơ phai nhạt & lệch chuẩn',
    stepsCount: 3,
    stepPreviews: [
      'Ngôn ngữ',
      'Sáng tạo thiếu chuẩn',
      'Thông tin sai lệch'
    ],
    transitionType: 'morph-cards-dusk',
    transitionMode: 'morph',
    effects: {
      disabled: false,
      revealEffect: 'stagger',
      staggerMs: 100,
      parallax: true,
      speed: 'medium'
    },
    cards: [
      {
        id: 's7-1',
        layoutId: 'card-1',
        title: 'Ngôn ngữ',
        description:
          'Tiếng lóng, viết tắt, ngôn ngữ mạng thiếu chuẩn mực ảnh hưởng sự trong sáng của tiếng Việt',
        accent: 'crimson'
      },
      {
        id: 's7-2',
        layoutId: 'card-2',
        title: 'Sáng tạo thiếu chuẩn',
        description:
          '"Câu view" bằng nội dung phản cảm, xuyên tạc hoặc thiếu tôn trọng di tích, lễ hội, trang phục truyền thống',
        accent: 'crimson'
      },
      {
        id: 's7-3',
        layoutId: 'card-3',
        title: 'Thông tin sai lệch',
        description:
          'Tin giả, thông tin sai lệch về lịch sử – văn hóa lan nhanh khi chưa kiểm chứng',
        accent: 'crimson'
      }
    ],
    speakerNotes: '',
    verificationNotes: '',
    imageSlot: {
      slotId: 'slide7_main',
      hint: 'người trẻ dùng mạng xã hội / cảnh báo thông tin sai lệch'
    },
    defaultImageLayout: 'strip-3',
    allowedImageLayouts: ALL_EDITABLE_PRESETS,
    imageFrameSlotIds: ['slide7_main', 'slide7_f2', 'slide7_f3', 'slide7_f4']
  },
  {
    id: 'dinh-huong',
    number: 7,
    shortName: 'Định hướng',
    partIndex: 4,
    partLabel: 'PHẦN 4a',
    sealLabel: 'PHẦN 4',
    title: 'Định hướng hành động cho người trẻ',
    stepsCount: 2,
    stepPreviews: [
      'Cột A: Nâng cao "bộ lọc" văn hóa & tư duy phản biện',
      'Cột B: Từ "tiêu thụ thụ động" sang "sáng tạo có trách nhiệm"'
    ],
    transitionType: 'morph-scale-to-cols',
    transitionMode: 'morph',
    effects: {
      disabled: false,
      revealEffect: 'stagger',
      staggerMs: 110,
      parallax: true,
      speed: 'medium'
    },
    cards: [
      {
        id: 's8-a',
        layoutId: 'scale-pan-left',
        title: 'A. Nâng cao "bộ lọc" văn hóa & tư duy phản biện',
        description:
          'Tìm nguồn chính thống; tỉnh táo trước trào lưu lệch chuẩn, lai căng, thương mại hóa thiếu tôn trọng giá trị gốc',
        accent: 'jade'
      },
      {
        id: 's8-b',
        layoutId: 'scale-pan-right',
        title: 'B. Từ "tiêu thụ thụ động" sang "sáng tạo có trách nhiệm"',
        description:
          'Dùng video ngắn, podcast, đồ họa, AI, chuyển đổi số kể chuyện văn hóa nhưng giữ đúng tinh thần cốt lõi',
        accent: 'crimson'
      }
    ],
    speakerNotes: '',
    verificationNotes: '',
    imageSlot: {
      slotId: 'slide8_main',
      hint: 'lễ hội truyền thống / sáng tạo nội dung số văn hóa'
    },
    defaultImageLayout: 'strip-3',
    allowedImageLayouts: ALL_EDITABLE_PRESETS,
    imageFrameSlotIds: ['slide8_main', 'slide8_f2', 'slide8_f3', 'slide8_f4']
  },
  {
    id: 'bon-viec-lam-ngay',
    number: 8,
    shortName: '4 việc làm ngay',
    partIndex: 4,
    partLabel: 'PHẦN 4b',
    sealLabel: 'PHẦN 4',
    title: 'Từ nhận thức đến hành động: 4 việc làm ngay',
    stepsCount: 4,
    stepPreviews: [
      'Theo dõi ít nhất 1 kênh chính thống về văn hóa, lịch sử Việt Nam',
      'Chia sẻ hoặc tạo 1 nội dung văn hóa đúng nguồn, có trách nhiệm',
      'Dùng tiếng Việt chuẩn mực khi đăng bài, bình luận',
      'Giảm 30 phút lướt mạng vô thức mỗi ngày'
    ],
    transitionType: 'morph-cards',
    transitionMode: 'fade-through',
    effects: {
      disabled: false,
      revealEffect: 'zoom-pop',
      staggerMs: 100,
      parallax: true,
      speed: 'medium'
    },
    cards: [
      {
        id: 's9-1',
        title: 'Việc 1',
        description: 'Theo dõi ít nhất 1 kênh chính thống về văn hóa, lịch sử Việt Nam',
        accent: 'jade'
      },
      {
        id: 's9-2',
        title: 'Việc 2',
        description: 'Chia sẻ hoặc tạo 1 nội dung văn hóa đúng nguồn, có trách nhiệm',
        accent: 'gold'
      },
      {
        id: 's9-3',
        title: 'Việc 3',
        description: 'Dùng tiếng Việt chuẩn mực khi đăng bài, bình luận',
        accent: 'crimson'
      },
      {
        id: 's9-4',
        title: 'Việc 4',
        description: 'Giảm 30 phút lướt mạng vô thức mỗi ngày',
        accent: 'ink'
      }
    ],
    speakerNotes: '',
    verificationNotes: '',
    imageSlot: {
      slotId: 'slide9_main',
      hint: 'người trẻ theo dõi, sáng tạo nội dung văn hóa chuẩn mực'
    },
    defaultImageLayout: 'none',
    allowedImageLayouts: ALL_EDITABLE_PRESETS,
    imageFrameSlotIds: ['slide9_main', 'slide9_f2', 'slide9_f3', 'slide9_f4']
  },
  {
    id: 'cung-dong-hanh',
    number: 9,
    shortName: 'Cùng đồng hành',
    partIndex: 4,
    partLabel: 'PHẦN 4c',
    sealLabel: 'PHẦN 4',
    title: 'Cùng đồng hành',
    stepsCount: 3,
    stepPreviews: [
      'Gia đình',
      'Nhà trường',
      'Bản thân người trẻ'
    ],
    transitionType: 'morph-cards',
    transitionMode: 'fade-through',
    effects: {
      disabled: false,
      revealEffect: 'stagger',
      staggerMs: 100,
      parallax: true,
      speed: 'medium'
    },
    cards: [
      {
        id: 's10-1',
        title: 'Gia đình',
        description: 'kể chuyện, giữ nếp sống và phong tục',
        accent: 'gold'
      },
      {
        id: 's10-2',
        title: 'Nhà trường',
        description: 'tổ chức hoạt động trải nghiệm, hướng dẫn tìm nguồn tin đáng tin cậy',
        accent: 'jade'
      },
      {
        id: 's10-3',
        title: 'Bản thân người trẻ',
        description: 'chủ động chọn lọc, sáng tạo và lan tỏa',
        accent: 'crimson'
      }
    ],
    speakerNotes: '',
    verificationNotes: '',
    imageSlot: {
      slotId: 'slide10_main',
      hint: 'gia đình, nhà trường và người trẻ cùng gìn giữ văn hóa'
    },
    defaultImageLayout: 'none',
    allowedImageLayouts: ALL_EDITABLE_PRESETS,
    imageFrameSlotIds: ['slide10_main', 'slide10_f2', 'slide10_f3', 'slide10_f4']
  },
  {
    id: 'qr-khao-sat',
    number: 10,
    shortName: 'QR Cam kết',
    partIndex: 4,
    partLabel: 'PHẦN 4d',
    sealLabel: 'PHẦN 4',
    title: 'Cam kết hành động',
    subtitle: 'Quét 1 mã · Tham gia khảo sát nhanh',
    stepsCount: 0,
    stepPreviews: [],
    transitionType: 'zoom-qr',
    transitionMode: 'fade-through',
    effects: {
      disabled: false,
      revealEffect: 'zoom-pop',
      speed: 'medium'
    },
    surveyQuestions: [
      '① Tuần này tôi sẽ… (chọn hành động cụ thể)'
    ],
    speakerNotes: '(Quét QR tham gia khảo sát Cam kết hành động)',
    verificationNotes: '',
    defaultImageLayout: 'none',
    allowedImageLayouts: ['none'],
    imageFrameSlotIds: [],
    imageLayoutLockedReason:
      'Slide QR chứa mã QR tĩnh kích thước lớn — không chèn ảnh để đảm bảo học sinh quét ổn định.'
  },
  {
    id: 'kq-khao-sat-2',
    number: 11,
    shortName: 'KQ Cam kết',
    partIndex: 4,
    partLabel: 'PHẦN 4e',
    sealLabel: 'PHẦN 4',
    title: 'Kết quả: Cam kết hành động',
    stepsCount: 2,
    stepPreviews: [
      'Biểu đồ Cam kết hành động tuần này',
      'Tổng kết cam kết'
    ],
    transitionType: 'morph-survey-to-chart',
    transitionMode: 'morph',
    effects: {
      disabled: false,
      revealEffect: 'stagger',
      staggerMs: 100,
      chartGrow: true,
      parallax: true,
      speed: 'medium'
    },
    chartTitle11: 'Cam kết hành động tuần này',
    commitSummaryPrefix11: 'Cả lớp cùng cam kết',
    speakerNotes: '(Tổng hợp kết quả khảo sát Cam kết hành động của lớp)',
    verificationNotes: '',
    imageSlot: {
      slotId: 'slide11_main',
      hint: 'ảnh nền mờ nhẹ không che biểu đồ'
    },
    defaultImageLayout: 'none',
    allowedImageLayouts: ALL_EDITABLE_PRESETS,
    imageFrameSlotIds: ['slide11_main', 'slide11_f2', 'slide11_f3', 'slide11_f4']
  },
  {
    id: 'y-nghia',
    number: 12,
    shortName: 'Ý nghĩa & Kết',
    partIndex: 5,
    partLabel: 'PHẦN 5',
    sealLabel: 'PHẦN 5',
    title: 'Ý nghĩa thuyết trình & Kết thúc',
    stepsCount: 5,
    stepPreviews: [
      'Ý nghĩa với tuổi trẻ',
      'Thông điệp',
      'Từ khóa 1: Bản lĩnh',
      'Từ khóa 2: Đối thoại',
      'Từ khóa 3: Bản sắc & Nguồn ảnh'
    ],
    transitionType: 'morph-meanings-to-close',
    transitionMode: 'morph',
    effects: {
      disabled: false,
      revealEffect: 'stagger',
      staggerMs: 110,
      keywordGlow: true,
      parallax: true,
      speed: 'medium'
    },
    cards: [
      {
        id: 's11-1',
        title: 'Ý nghĩa với tuổi trẻ',
        description:
          'Rèn bản lĩnh diễn đạt, tư duy lập luận đa chiều; tạo không gian đối thoại, lan tỏa giá trị thành hành động chung',
        accent: 'jade'
      }
    ],
    bottomStripLabel: 'Thông điệp',
    bottomLine:
      'Công nghệ là cơ hội lẫn thách thức — tận dụng thông minh để giữ gìn và quảng bá bản sắc Việt',
    speakerNotes: '',
    verificationNotes: '',
    imageSlot: {
      slotId: 'slide12_main',
      hint: 'Hoàng thành Thăng Long hoặc Văn Miếu'
    },
    defaultImageLayout: 'none',
    allowedImageLayouts: ALL_EDITABLE_PRESETS,
    imageFrameSlotIds: ['slide12_main', 'slide12_f2', 'slide12_f3', 'slide12_f4']
  },
  {
    id: 'thanh-vien',
    number: 13,
    shortName: 'Thành viên',
    partIndex: 5,
    partLabel: 'Đội ngũ',
    sealLabel: 'NHÓM 1',
    title: 'ĐỘI NGŨ THỰC HIỆN',
    subtitle: `Nhóm 1 · ${DEFAULT_TOTAL_MEMBERS} thành viên`,
    members,
    stepsCount: members.revealMode === 'step' ? members.length : 0,
    stepPreviews:
      members.revealMode === 'step'
        ? members.map((m, idx) => `${idx + 1}. ${m.people.join(' & ')} – ${m.role}`)
        : [],
    transitionType: 'morph-cover',
    transitionMode: 'fade-through',
    effects: {
      disabled: false,
      revealEffect: 'stagger',
      staggerMs: 450,
      parallax: false,
      speed: 'fast'
    },
    speakerNotes: '(Giới thiệu thành viên và vai trò trong nhóm)',
    verificationNotes: '',
    defaultImageLayout: 'none',
    allowedImageLayouts: ['none'],
    imageFrameSlotIds: MEMBER_ASSET_SLOTS.slice(0, Math.min(12, DEFAULT_TOTAL_MEMBERS)),
    imageLayoutLockedReason:
      'Slide giới thiệu thành viên dùng lưới chân dung riêng — bấm trực tiếp từng ảnh tròn hoặc vào Công cụ → Hình ảnh để tải ảnh thành viên.'
  },
  {
    id: 'video-ket',
    hidden: false,
    number: 14,
    shortName: 'Video kết',
    partIndex: 5,
    partLabel: 'PHẦN 5',
    sealLabel: 'VIDEO KẾT',
    title: 'Video kết thúc',
    subtitle: 'Tiết Nói và Nghe – Ngữ văn 12 | Nhóm 1',
    videoUrl: '',
    videoFit: 'contain',
    autoAdvanceOnEnd: false,
    skipIfNoVideo: false,
    stepsCount: 0,
    stepPreviews: [],
    transitionType: 'morph-cover',
    transitionMode: 'fade-through',
    effects: {
      disabled: false,
      parallax: false,
      speed: 'medium'
    },
    speakerNotes: '(Phát video kết thúc)',
    verificationNotes: '',
    defaultImageLayout: 'none',
    allowedImageLayouts: ['none'],
    imageFrameSlotIds: [],
    imageLayoutLockedReason:
      'Slide video kết thúc phát toàn màn hình 16:9 — bấm khung hoặc mở Công cụ → Hình ảnh để gắn video.'
  },
  {
    id: 'ket-thuc',
    number: 15,
    shortName: 'Cảm ơn',
    partIndex: 5,
    partLabel: 'PHẦN 5',
    sealLabel: 'KẾT THÚC',
    title: 'Cảm ơn',
    subtitle: 'Thầy Cô và các bạn đã lắng nghe',
    bottomLine: 'Rất mong nhận được những ý kiến đóng góp và trao đổi từ thầy cô cùng các bạn!',
    footerLabel: 'Tiết Nói và Nghe – Ngữ văn 12 | Nhóm 1',
    stepsCount: 0,
    stepPreviews: [],
    transitionType: 'morph-meanings-to-close',
    transitionMode: 'morph',
    effects: {
      disabled: false,
      parallax: false,
      speed: 'slow'
    },
    speakerNotes: '(Lời cảm ơn và mời thầy cô, các bạn đặt câu hỏi, trao đổi)',
    verificationNotes: '',
    defaultImageLayout: 'none',
    allowedImageLayouts: ['none'],
    imageFrameSlotIds: [],
    imageLayoutLockedReason:
      'Slide kết thúc sử dụng hoạt cảnh bình minh trống đồng và thư pháp bút lông vũ.'
  }
];

export const SLIDES_METADATA = SLIDES;

export const imageLayouts: Record<number, SlideCustomImageLayoutConfig> = Object.fromEntries(
  SLIDES.flatMap((s) => {
    const cfg = IMAGE_LAYOUTS_BY_ID[s.id];
    return cfg ? [[s.number, { ...cfg, slide: s.number, slideId: s.id }]] : [];
  })
);

export const EXTRA_SLIDE_SLOT_META: Record<
  number,
  { slotId: SharedAssetSlotId; hint: string }
> = Object.fromEntries(
  SLIDES.flatMap((s) => {
    const meta = EXTRA_SLIDE_SLOT_META_BY_ID[s.id];
    return meta ? [[s.number, meta]] : [];
  })
);

/**
 * CẤU HÌNH CHUYỂN CẢNH THEO TỪNG CẶP SLIDE (KEY THEO ID SLIDE, ≤ 700ms).
 * - Khi đi lùi (◀ Lùi), hệ thống tự phát ngược đúng hiệu ứng của cặp tương ứng.
 * - Slide QR ('qr-khao-sat') và các cặp khác mặc định dùng 'fade-through' (300ms, chỉ mờ qua).
 */
export const SLIDE_PAIR_TRANSITIONS: Record<string, SlidePairTransitionConfig> = {
  'mo-dau->bia': {
    effect: 'fade-through',
    durationMs: 400,
    label: 'Mờ qua'
  },
  'bia->lien-he': {
    effect: 'drum-ripple',
    durationMs: 700,
    label: 'Vòng trống đồng lan tỏa'
  },
  'lien-he->khong-gian-so': {
    effect: 'push-horizontal',
    durationMs: 550,
    label: 'Đẩy ngang'
  },
  'khong-gian-so->be-phong': {
    effect: 'open-light',
    durationMs: 650,
    label: 'Mở sáng'
  },
  'be-phong->luc-can': {
    effect: 'tone-morph',
    durationMs: 700,
    label: 'Morph chuyển tông xanh ngọc → chiều tà'
  },
  'luc-can->dinh-huong': {
    effect: 'merge-columns',
    durationMs: 700,
    label: 'Gộp cột'
  },
  'dinh-huong->bon-viec-lam-ngay': {
    effect: 'fade-through',
    durationMs: 300,
    label: 'Mờ qua'
  },
  'bon-viec-lam-ngay->cung-dong-hanh': {
    effect: 'fade-through',
    durationMs: 300,
    label: 'Mờ qua'
  },
  'cung-dong-hanh->qr-khao-sat': {
    effect: 'fade-through',
    durationMs: 300,
    label: 'Mờ qua (QR tĩnh)'
  },
  'qr-khao-sat->kq-khao-sat-2': {
    effect: 'fade-through',
    durationMs: 300,
    label: 'Mờ qua (QR tĩnh)'
  },
  'kq-khao-sat-2->y-nghia': {
    effect: 'return-drum',
    durationMs: 650,
    label: 'Thu trống đồng về kết'
  },
  'y-nghia->thanh-vien': {
    effect: 'fade-through',
    durationMs: 300,
    label: 'Mờ qua'
  },
  'thanh-vien->video-ket': {
    effect: 'tron-dong-mo',
    durationMs: 900,
    label: 'Trống đồng mở'
  },
  'video-ket->ket-thuc': {
    effect: 'toi-dan-tron-moc',
    durationMs: 1300,
    label: 'Video tối dần – Trống mọc'
  },
  'thanh-vien->ket-thuc': {
    effect: 'sunrise-drum',
    durationMs: 700,
    label: 'Mặt trời mọc'
  },
  'y-nghia->ket-thuc': {
    effect: 'sunrise-drum',
    durationMs: 700,
    label: 'Mặt trời mọc'
  }
};

export const DEFAULT_PAIR_TRANSITION: SlidePairTransitionConfig = {
  effect: 'fade-through',
  durationMs: 300,
  label: 'Mờ qua'
};

function resolveSlideIdFromInput(
  input: number | SlideId,
  slidesList: SlideDefinition[] = SLIDES
): SlideId | undefined {
  if (typeof input === 'string') return input;
  return (
    slidesList.find((s) => s.number === input)?.id ??
    SLIDES.find((s) => s.number === input)?.id
  );
}

export function getSlidePairTransition(
  fromSlide: number | SlideId,
  toSlide: number | SlideId,
  slidesList: SlideDefinition[] = SLIDES
): SlidePairTransitionConfig {
  const fromId = resolveSlideIdFromInput(fromSlide, slidesList);
  const toId = resolveSlideIdFromInput(toSlide, slidesList);
  if (!fromId || !toId || fromId === toId) return DEFAULT_PAIR_TRANSITION;
  if (fromId === 'qr-khao-sat' || toId === 'qr-khao-sat') {
    return DEFAULT_PAIR_TRANSITION;
  }
  const fromIdx = slidesList.findIndex((s) => s.id === fromId);
  const toIdx = slidesList.findIndex((s) => s.id === toId);
  const isAdjacent = fromIdx !== -1 && toIdx !== -1 && Math.abs(fromIdx - toIdx) === 1;
  if (!isAdjacent) return DEFAULT_PAIR_TRANSITION;
  return (
    SLIDE_PAIR_TRANSITIONS[`${fromId}->${toId}`] ??
    SLIDE_PAIR_TRANSITIONS[`${toId}->${fromId}`] ??
    DEFAULT_PAIR_TRANSITION
  );
}



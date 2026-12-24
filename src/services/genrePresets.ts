import type { ChoiceAuditEntry, GenreKey, StoryProject, VolumeNode } from '../types'

export interface GenrePreset {
  key: GenreKey
  label: string
  volumeLabel: string
  chapterLabel: string
  defaultStyleAnchor: string
  hint: string
  sampleOutline: (title: string) => VolumeNode[]
}
export function detectGenreFromText(text: string): { genre: GenreKey; confidence: number; reason: string } {
  const lower = text.toLowerCase()
  const keywords: Record<GenreKey, string[]> = {
    tu_tien: ['tu tiên', 'cảnh giới', 'đan dược', 'linh khí', 'phàm trần', 'độ kiếp', 'kiếm tu', 'phi thăng', 'thần thức', 'tông môn', 'dị giới', 'xuyên không', 'tu hành', 'kiếm khí'],
    hanh_dong: ['sinh tồn', 'súng', 'bắn', 'zombie', 'truy sát', 'chạy trốn', 'vũ khí', 'bom', 'đặc nhiệm', 'hiểm họa'],
    tinh_cam: ['tình yêu', 'hẹn hò', 'rung động', 'nắm tay', 'crush', 'thanh xuân', 'tình cảm', 'đô thị', 'nhung nhớ', 'hôn', 'hôn nhân', 'tổng tài'],
    truyen_ngan: ['truyện ngắn', 'hoài niệm', 'buổi chiều', 'góc phố', 'kỷ niệm', 'thoáng nghĩ', 'cô độc', 'lặng lẽ', 'tâm sự'],
    kich_ban_drama: ['kịch bản', 'drama', 'ngoại -', 'nội -', 'cảnh', 'quay', 'đạo diễn', 'diễn viên', 'quay phim', 'phòng họp', 'điều tra'],
  }

  let bestGenre: GenreKey = 'kich_ban_drama'
  let bestScore = 0
  let matchedKeyword = ''

  for (const [key, words] of Object.entries(keywords) as Array<[GenreKey, string[]]>) {
    let score = 0
    for (const w of words) {
      if (lower.includes(w)) {
        score += 1
        if (!matchedKeyword) matchedKeyword = w
      }
    }
    if (score > bestScore) {
      bestScore = score
      bestGenre = key
    }
  }

  const confidence = bestScore === 0 ? 0 : bestScore === 1 ? 0.65 : Math.min(1.0, 0.65 + (bestScore - 1) * 0.15)
  const reason = bestScore > 0
    ? `Phát hiện từ khóa đặc trưng ("${matchedKeyword}")`
    : 'Không đủ từ khóa rõ ràng, mặc định kịch bản drama'

  return { genre: bestGenre, confidence, reason }
}



export interface MiniChatReply {
  summary: string
  draftSnippet: string
  options: string[]
}
export interface PersonalAiSummary {
  total: number
  counts: { A: number; B: number; C: number; Khac: number }
  dominantLabel: string
  tasteNote: string
  recent: ChoiceAuditEntry[]
}

export function buildPersonalAiSummary(
  log: ChoiceAuditEntry[] = [],
): PersonalAiSummary {
  const counts = { A: 0, B: 0, C: 0, Khac: 0 }
  for (const entry of log) {
    const m = entry.selectedOption.trim().match(/^([ABC])[.)\s]/i)
    if (m) counts[m[1].toUpperCase() as 'A' | 'B' | 'C']++
    else counts.Khac++
  }

  const entries: Array<[string, number]> = [
    ['A', counts.A],
    ['B', counts.B],
    ['C', counts.C],
    ['Khác', counts.Khac],
  ]
  entries.sort((a, b) => b[1] - a[1])

  const total = log.length
  const dominantLabel = total === 0 ? 'Chưa có' : entries[0][0]
  const tasteNote =
    total === 0
      ? 'Chưa đủ dữ liệu chọn để tổng hợp gu.'
      : dominantLabel === 'A'
        ? 'Nghiêng về phản đòn nhanh, đẩy cao trào sớm.'
        : dominantLabel === 'B'
          ? 'Nghiêng về giấu bài, tăng chiều sâu tâm lý.'
          : dominantLabel === 'C'
            ? 'Nghiêng về đổi biến số, xoay trục đồng minh.'
            : 'Phân tán giữa nhiều hướng tùy biến.'

  return {
    total,
    counts,
    dominantLabel,
    tasteNote,
    recent: log.slice(0, 5),
  }
}
export const GENRE_PRESETS: Record<GenreKey, GenrePreset> = {
  tu_tien: {
    key: 'tu_tien',
    label: 'Tu tiên / Huyền huyễn',
    volumeLabel: 'Quyển',
    chapterLabel: 'Chương',
    defaultStyleAnchor: 'manhua ink wash, dramatic qi lighting, crisp lineart',
    hint: 'Nêu cảnh giới, cơ duyên hoặc nghịch cảnh mở đầu.',
    sampleOutline: (title) => [
      {
        id: 'vol-1',
        title: 'Quyển 1: Phàm Trần Tụ Khí',
        chapters: [
          { id: 'ch-1', title: `Chương 1: Khởi đầu của ${title}`, content: '' },
          { id: 'ch-2', title: 'Chương 2: Vết nứt dưới đáy vực', content: '' },
        ],
      },
    ],
  },
  hanh_dong: {
    key: 'hanh_dong',
    label: 'Hành động / Sinh tồn',
    volumeLabel: 'Mùa',
    chapterLabel: 'Tập',
    defaultStyleAnchor: 'gritty graphic novel, high contrast, motion blur',
    hint: 'Nêu bối cảnh sinh tồn, giới hạn thời gian và phe đối đầu.',
    sampleOutline: (title) => [
      {
        id: 'vol-1',
        title: 'Mùa 1: Vùng Cấm',
        chapters: [
          { id: 'ch-1', title: `Tập 1: Tín hiệu ${title}`, content: '' },
          { id: 'ch-2', title: 'Tập 2: Phục kích trong sương', content: '' },
        ],
      },
    ],
  },
  tinh_cam: {
    key: 'tinh_cam',
    label: 'Tình cảm / Đô thị',
    volumeLabel: 'Phần',
    chapterLabel: 'Chương',
    defaultStyleAnchor: 'soft webtoon lighting, warm palette, expressive eyes',
    hint: 'Nêu khoảng cách xuất phát, hiểu lầm cốt lõi và điểm chạm.',
    sampleOutline: (title) => [
      {
        id: 'vol-1',
        title: 'Phần 1: Lệch Nhịp',
        chapters: [
          { id: 'ch-1', title: `Chương 1: Cuộc gặp ở ${title}`, content: '' },
          { id: 'ch-2', title: 'Chương 2: Tin nhắn chưa gửi', content: '' },
        ],
      },
    ],
  },
  truyen_ngan: {
    key: 'truyen_ngan',
    label: 'Truyện ngắn',
    volumeLabel: 'Chùm',
    chapterLabel: 'Đoạn',
    defaultStyleAnchor: 'editorial illustration, moody shadows, minimal detail',
    hint: '1 ý tưởng sắc, 1 nhân vật chính, 1 cú đảo chiều cuối.',
    sampleOutline: (title) => [
      {
        id: 'vol-1',
        title: 'Chùm 1: Một Lần',
        chapters: [
          { id: 'ch-1', title: `Đoạn 1: Mở khóa ${title}`, content: '' },
          { id: 'ch-2', title: 'Đoạn 2: Cú chốt', content: '' },
        ],
      },
    ],
  },
  kich_ban_drama: {
    key: 'kich_ban_drama',
    label: 'Kịch bản Drama ngắn',
    volumeLabel: 'Hồi',
    chapterLabel: 'Cảnh',
    defaultStyleAnchor: 'cinematic short drama storyboard, 9:16 framing, sharp focus',
    hint: 'Xung đột mở ngay 15 giây đầu, cao trào ở cuối cảnh.',
    sampleOutline: (title) => [
      {
        id: 'vol-1',
        title: 'Hồi 1: Lật Mặt',
        chapters: [
          { id: 'ch-1', title: `Cảnh 1: Nội - Phòng họp (${title})`, content: '' },
          { id: 'ch-2', title: 'Cảnh 2: Ngoại - Bến cảng đêm', content: '' },
        ],
      },
    ],
  },
}

export function buildMiniChoicesFromQuestion(prompt: string): string[] {
  const lower = prompt.toLowerCase()
  if (lower.includes('biển') || lower.includes('đại dương')) {
    return [
      'A. Thở dưới nước + điều khiển áp suất dòng chảy (hướng chiến đấu).',
      'B. Nghe ký ức vật chìm dưới đáy biển (hướng trinh thám/giải mã).',
      'C. Đổi sinh lực lấy vật phẩm từ hệ thống (hướng sinh tồn thực dụng).',
    ]
  }
  return [
    'A. Phản đòn bằng quy tắc ngược (tạo cao trào nhanh).',
    'B. Giấu át chủ bài đến phút cuối (tăng chiều sâu tâm lý).',
    'C. Đổi đồng minh thành biến số bất ngờ.',
  ]
}
export function isBasicMiniQuestion(question: string): boolean {
  const cleanQ = question.trim()
  if (cleanQ.length <= 4) return true
  if (/^(alo|hi|hello|hey|chào|xin chào|ok|okay|test|ừ|ờ|à|ơi)[!.?]*$/i.test(cleanQ)) return true
  if (/(tính năng|hoạt động|dùng thế nào|cách dùng|hướng dẫn|byok|api key|Alpha)/i.test(cleanQ)) return true
  if (/(ngày mấy|hôm nay|nay là ngày|thứ mấy|mấy giờ|bây giờ là|năm nào)/i.test(cleanQ)) return true
  return false
}

export function buildMiniChatReply(params: {
  question: string
  project: StoryProject
  chapterTitle: string
  chapterTail: string
  recentAudit?: ChoiceAuditEntry[]
}): MiniChatReply {
  const { question, project, chapterTitle, chapterTail, recentAudit = [] } = params
  const cleanQ = question.trim()

  const isGreetingOrShort =
    cleanQ.length <= 4 ||
    /^(alo|hi|hello|hey|chào|xin chào|ok|okay|test|ừ|ờ|à|ơi)[!.?]*$/i.test(cleanQ)

  const isAppFeatureQuery =
    /(tính năng|hoạt động|dùng thế nào|cách dùng|hướng dẫn|byok|api key|Alpha)/i.test(cleanQ)

  const isDateTimeQuery =
    /(ngày mấy|hôm nay|nay là ngày|thứ mấy|mấy giờ|bây giờ là|năm nào)/i.test(cleanQ)

  if (isDateTimeQuery) {
    const nowStr = new Date().toLocaleString('vi-VN')
    const summary = [
      `Bây giờ là: ${nowStr}.`,
      `(Câu hỏi thời gian/ngày tháng không tốn lượt API).`,
    ].join('\n')
    return { summary, draftSnippet: '', options: [] }
  }

  if (isAppFeatureQuery) {
    const summary = [
      'BYOKAIT hỗ trợ các chức năng chính:',
      '• Soạn thảo và chỉnh sửa chương/cảnh.',
      '• Phản biện, đẩy cao trào hoặc rút gọn nhịp.',
      '• Lưu gu lựa chọn Gamma & trích gợi ý nhân vật.',
      '• Chạy Alpha (luật offline) hoặc BYOK Gemini.',
    ].join('\n')
    return { summary, draftSnippet: '', options: [] }
  }

  if (isGreetingOrShort) {
    const summary = [
      `Chào bạn! Bạn có thể đặt câu hỏi để AI gợi ý mở đầu cảnh, bấm chip Phản biện/Đẩy cao trào, hoặc hỏi số chương/từ hiện tại của dự án "${project.title}".`,
    ].join('\n')
    return { summary, draftSnippet: '', options: [] }
  }

  // 2. Làm sạch chapterTail tránh dính mẫu "A. ... B. ..." và cắt gọn theo ranh giới từ/dấu câu
  let rawTail = chapterTail.trim()
  const optionMatchIndex = rawTail.search(/[A-D]\.\s+/)
  if (optionMatchIndex !== -1) {
    rawTail = rawTail.slice(0, optionMatchIndex).trim()
  }
  let tailHint = rawTail.slice(-90)
  if (tailHint.length === rawTail.length) {
    // Nếu toàn bộ tail ngắn hơn 90 ký tự thì dùng nguyên vẹn
    // tailHint = tailHint
  } else {
    // Cắt từ khoảng trắng hoặc dấu câu đầu tiên từ trái sang trong chuỗi cắt để tránh cắt cụt giữa từ
    const spaceOrPunctIndex = tailHint.search(/[\s,.;:!?\-—]/)
    if (spaceOrPunctIndex > 0 && spaceOrPunctIndex < 30) {
      tailHint = tailHint.slice(spaceOrPunctIndex + 1).trim()
    }
  }

  const chatHistory = project.chatHistory || []
  const confirmedChoices: string[] = []
  for (const msg of chatHistory) {
    if (msg.options && msg.options.length > 0) {
      if (msg.selectedChoiceIndex !== undefined && msg.options[msg.selectedChoiceIndex]) {
        confirmedChoices.push(msg.options[msg.selectedChoiceIndex])
      } else if (msg.selectedOption) {
        confirmedChoices.push(msg.selectedOption)
      }
    }
  }

  const prefersFastTwist = recentAudit
    .slice(0, 5)
    .some((e) => /ngược|cao trào|đòn/i.test(e.selectedOption))

  const baseOptions = buildMiniChoicesFromQuestion(cleanQ)
  const options = prefersFastTwist
    ? [...baseOptions].sort((a, b) =>
        a.startsWith('A.') ? -1 : b.startsWith('A.') ? 1 : 0,
      )
    : baseOptions

  const contextPart = confirmedChoices.length > 0
    ? `[Đã chốt các hướng trước: ${confirmedChoices.join('; ')}] `
    : ''

  const draftSnippet = tailHint
    ? `${contextPart}Nối từ "${tailHint}" — ${cleanQ}: nhân vật giữ nhịp thở đều, ép đối thủ lộ sơ hở trước khi ra đòn.`
    : `${contextPart}Mở ${chapterTitle} theo hướng "${cleanQ}": đặt nhân vật vào thế bị ép chọn ngay trong 3 câu đầu.`

  const summary = [
    `Gợi ý mở đầu: ${draftSnippet}`,
    'Chọn 1 hướng bên dưới để chèn & ghi nhận xét:',
  ].join('\n')

  return { summary, draftSnippet, options }
}
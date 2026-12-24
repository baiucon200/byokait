import type { CharacterSuggestion, ChoiceAuditEntry, ResumePoint, StoryProject } from '../types'

const DESTRUCTIVE_INTENT_RE =
  /(xóa hết code|wipe_project|delete_all|drop\s+table|rm\s+-rf|exec_shell|<script)/i

export function sanitizeIdeaInput(raw: string): { text: string; flagged: boolean } {
  const flagged = DESTRUCTIVE_INTENT_RE.test(raw)
  const text = raw.replace(/<[^>]*>/g, '').trim()
  return { text, flagged }
}

/** Alpha: Điều hướng, điểm nối ca, kiểm tra thiếu trường trước khi xuất */
export function alphaBuildResumePoint(
  project: StoryProject,
  activeVolumeId?: string,
  activeChapterId?: string,
  cursorOffset = 0,
): ResumePoint {
  const vol = project.volumes.find((v) => v.id === activeVolumeId) || project.volumes[0]
  const chap = vol?.chapters.find((c) => c.id === activeChapterId) || vol?.chapters[0]
  const clean = (chap?.content || '').replace(/\s+/g, ' ').trim()
  const summary = clean ? `${clean.slice(0, 110)}${clean.length > 110 ? '…' : ''}` : 'Chưa có bản thảo.'
  const nextAction = chap
    ? `Viết tiếp "${chap.title}" (${vol?.title || 'Quyển'})`
    : 'Tạo chương đầu tiên để mở mạch.'

  return {
    volumeId: vol?.id,
    chapterId: chap?.id,
    cursorOffset,
    summary,
    nextAction,
    updatedAt: new Date().toISOString(),
  }
}

/** Beta: Quét tên riêng & tần suất để tạo gợi ý hồ sơ chờ duyệt (không tự ghi đè) */
export function betaExtractCharacterSuggestions(project: StoryProject): CharacterSuggestion[] {
  const existingAnchor = (project.characterAnchor || '').toLowerCase()
  const counts = new Map<string, number>()

  const junkWords = new Set([
    'chương', 'hồi', 'cảnh', 'nhân vật', 'cao trào', 'phản đòn', 'chủ bài',
    'giấu át', 'nối từ', 'mở cảnh', 'chọn', 'hướng', 'tính năng', 'tác phẩm',
    'nội dung', 'ngoại hình', 'vai trò', 'điểm neo', 'tôi', 'bạn', 'anh', 'em',
    'cô', 'cậu', 'hắn', 'nó', 'chúng', 'ai', 'gì', 'nào', 'khi', 'sau', 'trước',
    'trong', 'ngoài', 'trên', 'dưới', 'với', 'cho', 'của', 'và', 'hoặc', 'nhưng',
    'thì', 'là', 'mà', 'để', 'được', 'bị', 'đã', 'đang', 'sẽ', 'này', 'kia',
    'đó', 'đấy', 'a', 'b', 'c', 'd'
  ])

  for (const vol of project.volumes) {
    for (const chap of vol.chapters) {
      const text = chap.content || ''
      const matches = text.match(/(?<![\p{L}\p{N}])\p{Lu}\p{Ll}{1,}(?:\s+\p{Lu}\p{Ll}{1,}){0,2}(?![\p{L}\p{N}])/gu) || []
      for (const rawName of matches) {
        const name = rawName.trim()
        if (name.length < 2) continue

        // Kiểm tra dấu câu / ký hiệu lạ
        if (/[^\p{L}\s]/u.test(name)) continue

        const parts = name.split(/\s+/)
        if (parts.some((p) => p.length < 2)) continue

        const lowerName = name.toLowerCase()
        if (junkWords.has(lowerName)) continue
        if (parts.every((p) => junkWords.has(p.toLowerCase()))) continue

        // Loại bỏ các mẫu lựa chọn / gợi ý hệ thống hoặc mẫu rác
        if (/^(chương|hồi|cảnh|phần|tập|mùa|đoạn|chùm)\s+\d+/i.test(name)) continue

        counts.set(name, (counts.get(name) || 0) + 1)
      }
    }
  }

  const currentMap = new Map((project.characterSuggestions || []).map((s) => [s.name.toLowerCase(), s]))
  const results: CharacterSuggestion[] = []

  for (const [name, mentions] of counts.entries()) {
    if (mentions < 2) continue
    if (existingAnchor.includes(name.toLowerCase())) continue
    const prev = currentMap.get(name.toLowerCase())
    results.push({
      id: prev?.id || `char-${name.toLowerCase().replace(/\s+/g, '-')}`,
      name,
      roleHint: prev?.roleHint || 'Ứng viên nhân vật (chờ xác nhận)',
      anchorSnippet: prev?.anchorSnippet || `${name}: vai trò/ngoại hình cần chốt.`,
      mentions,
      isAiSuggestedName: true,
      status: prev?.status || 'pending',
    })
  }

  return results.sort((a, b) => b.mentions - a.mentions).slice(0, 12)
}

/** Gamma: Xếp hạng gu từ analyticsLog & cổng mở khóa tự động viết theo kế hoạch */
export function gammaEvaluateAutoWriteReadiness(project: StoryProject): {
  unlocked: boolean
  auditCount: number
  chaptersWithDraft: number
  hasAnchor: boolean
  reasons: string[]
} {
  const log: ChoiceAuditEntry[] = project.analyticsLog || []
  const auditCount = log.length
  const chaptersWithDraft = project.volumes.reduce(
    (sum, v) => sum + v.chapters.filter((c) => (c.content || '').trim().length >= 80).length,
    0,
  )
  const hasAnchor = Boolean((project.premise || '').trim() && (project.characterAnchor || '').trim())

  const reasons: string[] = []
  if (auditCount < 10) reasons.push(`Cần thêm ${10 - auditCount} lượt chốt lựa chọn`)
  if (chaptersWithDraft < 2) reasons.push(`Cần thêm ${2 - chaptersWithDraft} cảnh có bản thảo >= 80 từ`)
  if (!hasAnchor) reasons.push('Thiếu tiền đề hoặc điểm neo nhân vật')

  return {
    unlocked: reasons.length === 0,
    auditCount,
    chaptersWithDraft,
    hasAnchor,
    reasons,
  }
}
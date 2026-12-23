import { buildPersonalAiSummary, type GenrePreset } from './genrePresets'
import type { StoryProject, VolumeNode } from '../types'

const API_KEY_STORAGE = 'byokait_gemini_api_key'
const GEMINI_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent'

export type AiTaskMode = 'critique' | 'draft'

export function getGeminiApiKey(): string {
  return localStorage.getItem(API_KEY_STORAGE) || ''
}


export function setGeminiApiKey(key: string): void {
  const trimmed = key.trim()
  if (!trimmed) {
    localStorage.removeItem(API_KEY_STORAGE)
    return
  }
  localStorage.setItem(API_KEY_STORAGE, trimmed)
}

function buildAuthorGuide(project: StoryProject): string {
  const summary = buildPersonalAiSummary(project.analyticsLog || [])
  const chatHistory = project.chatHistory || []
  const allChoices: string[] = []

  for (const msg of chatHistory) {
    if (msg.options && msg.options.length > 0) {
      if (msg.selectedChoiceIndex !== undefined && msg.options[msg.selectedChoiceIndex]) {
        allChoices.push(msg.options[msg.selectedChoiceIndex])
      } else if (msg.selectedOption) {
        allChoices.push(msg.selectedOption)
      }
    }
  }

  const confirmedChoices = allChoices.slice(-5)

  const parts: string[] = []
  if (confirmedChoices.length > 0) {
    parts.push(`Lựa chọn đã chốt từ các lượt trước (bỏ qua nhánh không chọn):\n- ${confirmedChoices.join('\n- ')}`)
  }
  if (summary && String(summary).trim()) {
    parts.push(`Gu lựa chọn của tác giả (Trí tuệ cá nhân):\n${summary}`)
  }

  if (parts.length === 0) return ''
  return `\n${parts.join('\n\n')}`
}

function getChapterTail(content: string, maxChars = 1200): string {
  const trimmed = (content || '').trim()
  if (!trimmed) return '(Chương chưa có nội dung)'
  if (trimmed.length <= maxChars) return trimmed
  return `...${trimmed.slice(-maxChars)}`
}

function extractJsonArray(rawText: string): unknown {
  const cleaned = rawText
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim()
  const start = cleaned.indexOf('[')
  const end = cleaned.lastIndexOf(']')
  if (start === -1 || end === -1) {
    throw new Error('Không tìm thấy mảng JSON trong phản hồi.')
  }
  return JSON.parse(cleaned.slice(start, end + 1))
}

export async function generateOutlineWithGemini(params: {
  apiKey: string
  project: StoryProject
  preset: GenrePreset
}): Promise<{ ok: true; volumes: VolumeNode[] } | { ok: false; error: string }> {
  const { apiKey, project, preset } = params
  const prompt = [
    `Tạo dàn ý cho tác phẩm "${project.title}" thuộc thể loại ${preset.label}.`,
    `Tiền đề: ${project.premise || 'Chưa có'}.`,
    `Dùng nhãn ${preset.volumeLabel} và ${preset.chapterLabel}.`,
    'Chỉ trả về JSON array dạng: [{"title":"...","chapters":[{"title":"...","content":""}]}].',
    'Tối đa 2 quyển/hồi, mỗi quyển 2-3 chương/cảnh.',
    buildAuthorGuide(project),
  ]
    .filter(Boolean)
    .join('\n')

  try {
    const res = await fetch(`${GEMINI_ENDPOINT}?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
      }),
    })
    if (!res.ok) {
      return { ok: false, error: `Gemini lỗi HTTP ${res.status}.` }
    }
    const data = await res.json()
    const text =
      data?.candidates?.[0]?.content?.parts?.[0]?.text ?? ''
    const parsed = extractJsonArray(text)
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return { ok: false, error: 'Dữ liệu dàn ý rỗng.' }
    }
    const volumes: VolumeNode[] = parsed.map((v, vi) => ({
      id: `vol-${Date.now()}-${vi}`,
      title: String((v as { title?: string }).title || `${preset.volumeLabel} ${vi + 1}`),
      chapters: Array.isArray((v as { chapters?: unknown[] }).chapters)
        ? (v as { chapters: Array<{ title?: string; content?: string }> }).chapters.map(
            (c, ci) => ({
              id: `ch-${Date.now()}-${vi}-${ci}`,
              title: String(c?.title || `${preset.chapterLabel} ${ci + 1}`),
              content: String(c?.content || ''),
            }),
          )
        : [],
    }))
    return { ok: true, volumes }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Lỗi gọi Gemini API.',
    }
  }
}

export async function draftChapterWithGemini(params: {
  apiKey: string
  project: StoryProject
  chapterTitle: string
  instruction: string
  chapterContent?: string
  taskMode?: AiTaskMode
}): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const {
    apiKey,
    project,
    chapterTitle,
    instruction,
    chapterContent = '',
    taskMode = 'draft',
  } = params

  const layer1 = [
    `[Lớp 1 - Luật & neo tác phẩm]`,
    `- Tên: ${project.title}`,
    `- Thể loại: ${project.genre}`,
    `- Tiền đề: ${project.premise || 'Chưa có'}`,
    `- Neo nhân vật: ${project.characterAnchor || 'Chưa có'}`,
    `- Neo phong cách: ${project.styleAnchor || 'Chưa có'}`,
  ].join('\n')

  const layer2 = [
    `[Lớp 2 - Cảnh đang mở]`,
    `- Tiêu đề cảnh: ${chapterTitle}`,
    `- Nội dung đuôi cảnh:\n${getChapterTail(chapterContent, 1200)}`,
  ].join('\n')

  const layer3 =
    taskMode === 'critique'
      ? [
          `[Lớp 3 - Yêu cầu duy nhất]`,
          `Phản biện cảnh hiện tại. Không tự viết đè bản thảo dài.`,
          `Định dạng bắt buộc chính xác:`,
          `1. [Gạch đầu dòng chỉ ra lỗi logic/nhịp/nhân vật 1]`,
          `2. [Gạch đầu dòng chỉ ra lỗi logic/nhịp/nhân vật 2]`,
          `3. [Gạch đầu dòng chỉ ra lỗi logic/nhịp/nhân vật 3]`,
          `Phương án sửa: [1 dòng ngắn gọn]`,
          `Yêu cầu thêm từ tác giả: ${instruction || 'Không có'}`,
        ].join('\n')
      : [
          `[Lớp 3 - Yêu cầu duy nhất]`,
          `Viết/sửa theo yêu cầu, giữ đúng mạch và giọng văn đoạn cuối, cô đọng, tiếng Việt.`,
          `Yêu cầu: ${instruction || 'Viết cảnh có xung đột rõ ràng, cô đọng, tiếng Việt.'}`,
        ].join('\n')

  const prompt = [layer1, layer2, layer3, buildAuthorGuide(project)]
    .filter(Boolean)
    .join('\n\n')

  try {
    const res = await fetch(`${GEMINI_ENDPOINT}?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
      }),
    })
    if (!res.ok) {
      return { ok: false, error: `Gemini lỗi HTTP ${res.status}.` }
    }
    const data = await res.json()
    const text = String(data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '').trim()
    if (!text) return { ok: false, error: 'Gemini trả về rỗng.' }
    return { ok: true, text }
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Lỗi gọi Gemini API.',
    }
  }
}
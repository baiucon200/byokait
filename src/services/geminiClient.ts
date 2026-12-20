import { buildPersonalAiSummary, type GenrePreset } from './genrePresets'
import type { StoryProject, VolumeNode } from '../types'

const API_KEY_STORAGE = 'byokait_gemini_api_key'
const GEMINI_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent'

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
}): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  const { apiKey, project, chapterTitle, instruction } = params
  const prompt = [
    `Viết tiếp nội dung cho "${chapterTitle}" của tác phẩm "${project.title}" (${project.genre}).`,
    `Nhân vật/phong cách: ${project.characterAnchor} | ${project.styleAnchor}.`,
    `Yêu cầu: ${instruction || 'Viết cảnh có xung đột rõ ràng, cô đọng, tiếng Việt.'}`,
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
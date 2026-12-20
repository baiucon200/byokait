import type { ChapterNode, VolumeNode } from '../types'

export interface ImportPreview {
  fileName: string
  suggestedTitle: string
  volumes: VolumeNode[]
  totalChapters: number
  warning?: string
}

const VOL_RE =
  /^(?:#{1,2}\s*)?(?:quyển|tập|mùa|phần|hồi|chùm|volume|vol|book)\s+(\d+|[ivxlcdm]+)\b[:.\-–—\s]*(.*)$/i
const CH_RE =
  /^(?:#{2,3}\s*)?(?:chương|cảnh|đoạn|chapter|chap|ep|episode)\s+(\d+|[ivxlcdm]+)\b[:.\-–—\s]*(.*)$/i

export function parseTextToStructure(
  fileName: string,
  rawText: string,
): ImportPreview {
  const suggestedTitle =
    fileName.replace(/\.(txt|md)$/i, '').trim() || 'Tác phẩm nhập'
  const lines = rawText.replace(/\r\n/g, '\n').split('\n')

  const volumes: VolumeNode[] = []
  let currentVol: VolumeNode | null = null
  let currentCh: ChapterNode | null = null
  const buffer: string[] = []

  const flushChapter = () => {
    if (!currentCh) return
    currentCh.content = buffer.join('\n').trim()
    buffer.length = 0
  }

  const ensureVolume = (title = 'Tập 1: Mở đầu') => {
    if (!currentVol) {
      currentVol = {
        id: `vol-${Date.now()}-${volumes.length}`,
        title,
        chapters: [],
      }
      volumes.push(currentVol)
    }
    return currentVol
  }

  for (const line of lines) {
    const trimmed = line.trim()
    const isHeadingCandidate = trimmed.length > 0 && trimmed.length <= 90

    if (isHeadingCandidate && VOL_RE.test(trimmed)) {
      flushChapter()
      currentCh = null
      currentVol = {
        id: `vol-${Date.now()}-${volumes.length}`,
        title: trimmed.replace(/^#+\s*/, ''),
        chapters: [],
      }
      volumes.push(currentVol)
      continue
    }

    if (isHeadingCandidate && CH_RE.test(trimmed)) {
      flushChapter()
      const vol = ensureVolume()
      currentCh = {
        id: `ch-${Date.now()}-${vol.chapters.length}-${Math.random().toString(36).slice(2, 6)}`,
        title: trimmed.replace(/^#+\s*/, ''),
        content: '',
      }
      vol.chapters.push(currentCh)
      continue
    }

    if (!currentCh && trimmed.length > 0) {
      const vol = ensureVolume()
      currentCh = {
        id: `ch-${Date.now()}-intro`,
        title: 'Mở đầu',
        content: '',
      }
      vol.chapters.push(currentCh)
    }
    buffer.push(line)
  }

  flushChapter()

  const totalChapters = volumes.reduce((sum, v) => sum + v.chapters.length, 0)
  const warning =
    totalChapters <= 1
      ? 'Không nhận diện được mốc Tập/Chương rõ ràng — toàn bộ nội dung đã gom vào 1 chương.'
      : undefined

  return { fileName, suggestedTitle, volumes, totalChapters, warning }
}
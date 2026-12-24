import { useState, type Dispatch, type SetStateAction } from 'react'
import type { ChapterNode, StoryProject } from '../types'
import { parseTextToStructure } from '../services/fileImporter'
import { buildPanelsFromChapter, formatStoryboardMarkdown } from '../services/storyboardExporter'
import { exportProjectJson, importProjectJson } from '../services/storage'

export type ImportPreview = ReturnType<typeof parseTextToStructure>

interface UseStoryExportImportParams {
  activeProject: StoryProject | null
  activeChapter: ChapterNode | null
  setProjects: Dispatch<SetStateAction<StoryProject[]>>
  setActiveProjectId: Dispatch<SetStateAction<string>>
  setActiveChapterId: Dispatch<SetStateAction<string>>
  setStatusMsg: Dispatch<SetStateAction<string>>
}

function downloadBlob(content: string, mimeType: string, filename: string) {
  const blob = new Blob([content], { type: mimeType })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

function toSlug(title: string): string {
  return (
    title
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'tac-pham'
  )
}

export function useStoryExportImport({
  activeProject,
  activeChapter,
  setProjects,
  setActiveProjectId,
  setActiveChapterId,
  setStatusMsg,
}: UseStoryExportImportParams) {
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null)
  const [storyboardMd, setStoryboardMd] = useState('')

  async function handleFileImport(file: File) {
    const ext = file.name.split('.').pop()?.toLowerCase()
    if (ext !== 'txt' && ext !== 'md') {
      setStatusMsg('Chỉ hỗ trợ file .txt hoặc .md.')
      return
    }
    if (file.size > 1_500_000) {
      setStatusMsg('File vượt ~1.5MB — có thể làm đầy localStorage.')
    } else {
      setStatusMsg('')
    }
    const text = await file.text()
    setImportPreview(parseTextToStructure(file.name, text))
  }

  function handleConfirmImportProject() {
    if (!importPreview) return
    const newProjId = 'proj-' + Date.now()
    const firstVol = importPreview.volumes[0]
    const firstChId = firstVol?.chapters[0]?.id || ''

    const newProj: StoryProject = {
      id: newProjId,
      title: importPreview.suggestedTitle,
      genre: activeProject?.genre || 'kich_ban_drama',
      premise: `Nhập tự động từ file ${importPreview.fileName}`,
      styleAnchor: '',
      characterAnchor: '',
      volumes: importPreview.volumes,
      chatHistory: [],
      analyticsLog: [],
      updatedAt: new Date().toISOString(),
    }

    setProjects((prev) => [newProj, ...prev])
    setActiveProjectId(newProjId)
    setActiveChapterId(firstChId)
    setImportPreview(null)
    setStatusMsg(`Đã tạo tác phẩm "${newProj.title}" từ file thành công.`)
  }

  function handleExportStoryboard() {
    if (!activeProject || !activeChapter) return
    const panels = buildPanelsFromChapter(
      activeProject,
      activeChapter.title,
      activeChapter.content,
    )
    const md = formatStoryboardMarkdown(activeProject, activeChapter.title, panels)
    setStoryboardMd(md)
    downloadBlob(
      md,
      'text/markdown;charset=utf-8',
      `${activeProject.title.toLowerCase().replace(/\s+/g, '-')}-storyboard.md`,
    )
    setStatusMsg('Đã xuất .md')
  }

  function handleExportAuditMd() {
    if (!activeProject) return
    const log = activeProject.analyticsLog || []
    const md = log
      .map(
        (e) =>
          `- [${e.selectedAt.slice(0, 10)}] **${e.chapterTitle}** (${e.genre})\n  - Prompt: ${e.prompt}\n  - Đã chọn: ${e.selectedOption}`,
      )
      .join('\n\n')
    const fullMd = `# Bản phân tích & Rút kinh nghiệm - ${activeProject.title}\n\n${md}`
    downloadBlob(
      fullMd,
      'text/markdown;charset=utf-8',
      `${activeProject.title.toLowerCase().replace(/\s+/g, '-')}-audit.md`,
    )
    setStatusMsg('Đã xuất file phân tích (.md).')
  }

  function handleExportBackup() {
    if (!activeProject) return
    const json = exportProjectJson(activeProject)
    const date = new Date().toISOString().slice(0, 10)
    downloadBlob(json, 'application/json;charset=utf-8', `${toSlug(activeProject.title)}-${date}.json`)
    setStatusMsg('Đã xuất tác phẩm (.json).')
  }

  function handleImportBackup(rawJson: string) {
    const res = importProjectJson(rawJson)
    if (!res.ok) return res
    const newProj = res.project
    setProjects((prev) => [newProj, ...prev])
    setActiveProjectId(newProj.id)
    setActiveChapterId(newProj.volumes[0]?.chapters[0]?.id || '')
    setStatusMsg(`Đã nhập tác phẩm "${newProj.title}" thành công.`)
    return { ok: true as const }
  }

  return {
    importPreview,
    setImportPreview,
    storyboardMd,
    setStoryboardMd,
    handleFileImport,
    handleConfirmImportProject,
    handleExportStoryboard,
    handleExportAuditMd,
    handleExportBackup,
    handleImportBackup,
  }
}
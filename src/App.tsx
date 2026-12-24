import { useEffect, useMemo, useState } from 'react'
import { ChatComposer } from './components/ChatComposer'
import { SettingsPanel } from './components/SettingsPanel'
import { TopHeader } from './components/TopHeader'
import { CharacterPanel } from './components/CharacterPanel'
import { TreeSidebar } from './components/TreeSidebar'
import { ReviewPlanPanel } from './components/ReviewPlanPanel'
import { ImportPreviewModal } from './components/ImportPreviewModal'
import {
  alphaBuildResumePoint,
  betaExtractCharacterSuggestions,
  gammaEvaluateAutoWriteReadiness,
  sanitizeIdeaInput,
} from './services/miniRouter'
import {
  buildMiniChatReply,
  GENRE_PRESETS,
  isBasicMiniQuestion,
  detectGenreFromText,
} from './services/genrePresets'
import {
  draftChapterWithGemini,
  generateOutlineWithGemini,
  getGeminiApiKey,
  type AiTaskMode,
} from './services/geminiClient'
import {
  exportProjectJson,
  importProjectJson,
  loadPrefs,
  loadProjects,
  resetAllLocalData,
  savePrefs,
} from './services/storage'
import {
  buildPanelsFromChapter,
  formatStoryboardMarkdown,
} from './services/storyboardExporter'

import type { ChatMessage, ChoiceAuditEntry, StoryProject } from './types'
import { parseTextToStructure, type ImportPreview } from './services/fileImporter'
import './index.css'

type FlowStateResult = {
  historyOpen: boolean
  flowPhase: 'idle' | 'review'
  pendingPlan: { title: string; volumeTitle: string; chapterTitles: string[] } | null
}

function loadFlowState(): FlowStateResult {
  try {
    const raw = localStorage.getItem('byokait_flow_state_v1')
    if (raw) {
      const data = JSON.parse(raw)
      const hasPlan = Boolean(data.pendingPlan)
      const flowPhase: 'idle' | 'review' = hasPlan ? 'review' : 'idle'
      return {
        historyOpen: Boolean(data.historyOpen),
        flowPhase,
        pendingPlan: hasPlan ? data.pendingPlan : null,
      }
    }
  } catch {}
  return {
    historyOpen: false,
    flowPhase: 'idle',
    pendingPlan: null,
  }
}

export function App() {
  const [projects, setProjects] = useState<StoryProject[]>(() => loadProjects())
  const [prefs, setPrefs] = useState(() => loadPrefs())
  const [activeProjectId, setActiveProjectId] = useState<string>(
    () => prefs.activeProjectId || projects[0]?.id || '',
  )
  const [activeChapterId, setActiveChapterId] = useState<string>(() => {
    const first = projects[0]?.volumes[0]?.chapters[0]
    return first?.id || ''
  })
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [promptInput, setPromptInput] = useState('')
  const [aiMode, setAiMode] = useState<'auto' | 'mini' | 'gemini'>('auto')
  const [choices, setChoices] = useState<string[]>([])
  const [leftTab, setLeftTab] = useState<'structure' | 'notes'>('structure')
  const initialFlow = loadFlowState()
  const [historyOpen, setHistoryOpen] = useState(initialFlow.historyOpen)
  const [flowPhase, setFlowPhase] = useState<'idle' | 'review' | 'executing'>(initialFlow.flowPhase)
  const [pendingPlan, setPendingPlan] = useState<{ title: string; volumeTitle: string; chapterTitles: string[] } | null>(initialFlow.pendingPlan)
  const [streamingChapterId, setStreamingChapterId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [statusMsg, setStatusMsg] = useState('')
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null)
  const [storyboardMd, setStoryboardMd] = useState('')

  const MAX_TRIAL_USES = 5

  const [trialRemaining, setTrialRemaining] = useState<number>(() => {
    try {
      const stored = localStorage.getItem('byokait_trial_remaining')
      if (stored !== null) {
        const parsed = parseInt(stored, 10)
        if (!isNaN(parsed)) return Math.max(0, Math.min(parsed, MAX_TRIAL_USES))
      }
    } catch {}
    return MAX_TRIAL_USES
  })

  useEffect(() => {
    try {
      localStorage.setItem('byokait_trial_remaining', String(Math.max(0, Math.min(trialRemaining, MAX_TRIAL_USES))))
    } catch {}
  }, [trialRemaining])
  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || projects[0],
    [projects, activeProjectId],
  )

  const gammaReadiness = useMemo(
    () => (activeProject ? gammaEvaluateAutoWriteReadiness(activeProject) : null),
    [activeProject],
  )

  const activeChapter = useMemo(() => {
    if (!activeProject) return undefined
    for (const v of activeProject.volumes) {
      const found = v.chapters.find((c) => c.id === activeChapterId)
      if (found) return found
    }
    return activeProject.volumes[0]?.chapters[0]
  }, [activeProject, activeChapterId])

  const activeVolume = useMemo(() => {
    if (!activeProject || !activeChapter) return undefined
    return activeProject.volumes.find((v) => v.chapters.some((c) => c.id === activeChapter.id))
  }, [activeProject, activeChapter])

  useEffect(() => {
    try {
      const stateObj = {
        historyOpen,
        flowPhase: flowPhase === 'executing' ? 'idle' : flowPhase,
        pendingPlan,
      }
      localStorage.setItem('byokait_flow_state_v1', JSON.stringify(stateObj))
    } catch {}
  }, [historyOpen, flowPhase, pendingPlan])

  useEffect(() => {
    const next = { ...prefs, activeProjectId: activeProject?.id || null }
    savePrefs(next)
  }, [prefs, activeProject?.id])


  function updateProject(updater: (p: StoryProject) => StoryProject) {
    if (!activeProject) return
    setProjects((prev) =>
      prev.map((p) =>
        p.id === activeProject.id
          ? { ...updater(p), updatedAt: new Date().toISOString() }
          : p,
      ),
    )
  }
  function syncGenreSuggestion(projectId: string, text: string) {
    setProjects((prev) =>
      prev.map((p) => {
        if (p.id !== projectId) return p
        if (p.genreLocked) return p
        const detected = detectGenreFromText(text)
        if (detected.genre !== p.genre && detected.confidence >= 0.6) {
          return {
            ...p,
            suggestedGenre: { key: detected.genre, reason: detected.reason },
          }
        }
        return p
      }),
    )
  }
  function handleUpdateCharacterSuggestion(suggestionId: string, status: 'applied' | 'dismissed') {
    if (!activeProject) return
    const suggestions = activeProject.characterSuggestions || []
    const target = suggestions.find((s) => s.id === suggestionId)
    if (!target) return

    let newCharacterAnchor = activeProject.characterAnchor
    if (status === 'applied') {
      const snippet = target.anchorSnippet || `${target.name}: ${target.roleHint}`
      const existingProfiles = activeProject.characterAnchor
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean)
      
      const snippetLower = snippet.toLowerCase()
      const isDuplicate = existingProfiles.some((p) => p.toLowerCase() === snippetLower)

      if (!isDuplicate) {
        newCharacterAnchor = activeProject.characterAnchor.trim()
          ? `${activeProject.characterAnchor.trim()} | ${snippet}`
          : snippet
      }
    }

    const updatedSuggestions = suggestions.map((s) =>
      s.id === suggestionId ? { ...s, status } : s,
    )

    updateProject((p) => ({
      ...p,
      characterAnchor: newCharacterAnchor,
      characterSuggestions: updatedSuggestions,
    }))
  }

  function handleExtractCharacterSuggestions() {
    if (!activeProject) return
    const suggestions = betaExtractCharacterSuggestions(activeProject)
    updateProject((p) => ({
      ...p,
      characterSuggestions: suggestions,
    }))
  }

  function handleSyncResumePoint(
    cursorOffset = 0,
    overrideVolumeId?: string,
    overrideChapterId?: string,
  ) {
    if (!activeProject) return
    const resumePoint = alphaBuildResumePoint(
      activeProject,
      overrideVolumeId ?? activeVolume?.id,
      overrideChapterId ?? activeChapter?.id,
      cursorOffset,
    )
    updateProject((p) => ({
      ...p,
      resumePoint,
    }))
  }

  function handleToggleVolumeCollapse(volumeId: string) {
    if (!activeProject) return
    updateProject((p) => {
      const current = p.collapsedVolumeIds || []
      const next = current.includes(volumeId)
        ? current.filter((id) => id !== volumeId)
        : [...current, volumeId]
      return {
        ...p,
        collapsedVolumeIds: next,
      }
    })
  }

  function handleResumeLastPoint() {
    if (!activeProject?.resumePoint?.chapterId) return
    const targetChId = activeProject.resumePoint.chapterId
    setActiveChapterId(targetChId)
    // Also find volume for targetChId if needed
    let targetVolId: string | undefined
    for (const v of activeProject.volumes) {
      if (v.chapters.some((c) => c.id === targetChId)) {
        targetVolId = v.id
        break
      }
    }
    handleSyncResumePoint(0, targetVolId, targetChId)
    setStatusMsg('Đã nhảy đến điểm tiếp tục từ lần trước.')
  }



  function appendChat(msg: ChatMessage) {
    updateProject((p) => ({
      ...p,
      chatHistory: [...(p.chatHistory || []), msg],
    }))
  }

  function handleSelectOption(messageId: string, option: string, choiceIndex?: number) {
    if (!activeProject || !activeChapter) return
    const history = activeProject.chatHistory || []
    const targetMsg = history.find((m) => m.id === messageId)
    if (
      targetMsg?.selectedOption === option &&
      (choiceIndex === undefined || targetMsg?.selectedChoiceIndex === choiceIndex)
    ) {
      return
    }
    const msgIdx = history.findIndex((m) => m.id === messageId)
    const prevUserPrompt =
      msgIdx > 0
        ? [...history.slice(0, msgIdx)].reverse().find((m) => m.role === 'user')?.content || ''
        : ''

    const entry: ChoiceAuditEntry = {
      id: `audit-${Date.now()}`,
      chapterTitle: activeChapter.title,
      genre: activeProject.genre,
      prompt: prevUserPrompt,
      selectedOption: option,
      selectedAt: new Date().toISOString(),
    }

    updateProject((p) => ({
      ...p,
      chatHistory: (p.chatHistory || []).map((m) =>
        m.id === messageId
          ? {
              ...m,
              selectedOption: option,
              selectedChoiceIndex: choiceIndex !== undefined ? choiceIndex : m.selectedChoiceIndex,
            }
          : m,
      ),
      analyticsLog: [entry, ...(p.analyticsLog || [])].slice(0, 50),
    }))

    handleChapterContentChange(
      activeChapter.content ? `${activeChapter.content}\n\n${option}` : option,
    )
    setStatusMsg('Đã check lựa chọn, chèn vào chương và lưu bản phân tích.')
  }

const APP_FEATURE_QUERY_RE =
  /(tính năng|hoạt động|dùng thế nào|cách dùng|hướng dẫn|byok|api key|Alpha)/i

const STATUS_QUERY_RE =
  /(tiến độ|tổng số từ|thống kê|tác phẩm có bao nhiêu|tình trạng dự án|bao nhiêu chữ|bao nhiêu từ)/i

function buildProjectStatusReply(project: StoryProject, activeChapterTitle?: string): string {
  const volumes = project.volumes || []
  const totalVolumes = volumes.length
  let totalChapters = 0
  let totalWords = 0

  for (const v of volumes) {
    const chapters = v.chapters || []
    totalChapters += chapters.length
    for (const c of chapters) {
      const text = (c.content || '').trim()
      if (text) {
        totalWords += text.split(/\s+/).length
      }
    }
  }

  const preset = GENRE_PRESETS[project.genre]
  return [
    `[Thống kê tác phẩm: ${project.title}]`,
    `- Thể loại: ${preset?.label || project.genre}`,
    `- Tổng số ${preset?.volumeLabel || 'Quyển'}: ${totalVolumes}`,
    `- Tổng số ${preset?.chapterLabel || 'Chương'}: ${totalChapters}`,
    `- Tổng số từ (ước tính): ${totalWords} từ`,
    activeChapterTitle ? `- Chương đang mở: ${activeChapterTitle}` : '',
  ]
    .filter(Boolean)
    .join('\n')
}

  async function handleSendPrompt(customPrompt?: string) {
    const promptToSend = customPrompt !== undefined ? customPrompt : promptInput
    if (!activeProject || !activeChapter || !promptToSend.trim()) return
    const { text: cleanText, flagged } = sanitizeIdeaInput(promptToSend)
    const q = cleanText.trim()
    if (!q) return
    if (customPrompt === undefined) {
      setPromptInput('')
    }

    const finalContent = flagged ? `[Đã gắn cờ lọc rác] ${q}` : q

    appendChat({
      id: `msg-${Date.now()}-u`,
      role: 'user',
      content: finalContent,
      mode: aiMode,
      createdAt: new Date().toISOString(),
    })
    syncGenreSuggestion(activeProject.id, `${activeProject.premise || ''} ${finalContent}`)
    if (STATUS_QUERY_RE.test(q)) {
      setChoices([])
      appendChat({
        id: `msg-${Date.now()}-a`,
        role: 'assistant',
        content: buildProjectStatusReply(activeProject, activeChapter.title),
        mode: 'mini',
        createdAt: new Date().toISOString(),
      })
      setStatusMsg('Đã trả lời thông tin trực tiếp từ dữ liệu tác phẩm.')
      return
    }

    if (APP_FEATURE_QUERY_RE.test(q)) {
      setChoices([])
      appendChat({
        id: `msg-${Date.now()}-a`,
        role: 'assistant',
        content: [
          '[Hướng dẫn tính năng BYOKAIT]',
          'BYOKAIT hỗ trợ các chức năng chính:',
          '1. Soạn thảo và chỉnh sửa chương/cảnh truyện chữ hoặc kịch bản drama.',
          '2. Phản biện, đẩy cao trào, rút gọn nhịp độ bằng Alpha hoặc BYOK Gemini.',
          '3. Lưu gu lựa chọn cá nhân hóa qua hệ thống Gamma.',
          '4. Trích xuất gợi ý nhân vật từ nội dung tác phẩm.',
          '5. Quản lý cấu trúc tác phẩm theo Quyển/Hồi/Chương/Cảnh và xuất file (Storyboard .md, JSON backup).',
        ].join('\n'),
        mode: 'mini',
        createdAt: new Date().toISOString(),
      })
      setStatusMsg('Đã trả lời hướng dẫn tính năng ứng dụng.')
      return
    }


    if (flagged) {
      setChoices([])
      appendChat({
        id: `msg-${Date.now()}-a`,
        role: 'assistant',
        content: 'Prompt đã bị gắn cờ lọc rác, bỏ qua sinh lựa chọn và kế hoạch tự động.',
        mode: aiMode,
        createdAt: new Date().toISOString(),
      })
      return
    }

    const miniReply = buildMiniChatReply({
      question: q,
      project: activeProject,
      chapterTitle: activeChapter.title,
      chapterTail: activeChapter.content,
      recentAudit: activeProject.analyticsLog,
    })
    const isCritique = q.startsWith('Phản biện cảnh')
    const taskMode: AiTaskMode = isCritique ? 'critique' : 'draft'
    const isOutlineRequest = /^(lập dàn ý|tạo dàn ý|kế hoạch)/i.test(q)
    setChoices(miniReply.options)

    if (!customPrompt && !isCritique && isOutlineRequest) {
      const preset = GENRE_PRESETS[activeProject.genre]
      setPendingPlan({
        title: q,
        volumeTitle: `${preset.volumeLabel}: ${q}`,
        chapterTitles: miniReply.options.length > 0 ? miniReply.options : [`${preset.chapterLabel} 1`, `${preset.chapterLabel} 2`],
      })
      setFlowPhase('review')
    }

    const key = getGeminiApiKey()
    const useGemini = aiMode === 'gemini' || (aiMode === 'auto' && Boolean(key))

    const receipts: string[] = []
    if (q.toLowerCase().startsWith('cập nhật tên') || q.toLowerCase().startsWith('đổi tên')) {
      receipts.push(`Đã cập nhật tên main: ${q}`)
    }

    if (!useGemini || !key) {
      // Check if we can try trial chat before falling back to Alpha when user has no BYOK key
      let trialSuccess = false
      const isBasic = isBasicMiniQuestion(q)
      if (!isBasic && (aiMode === 'auto' || aiMode === 'gemini') && trialRemaining > 0) {
        setBusy(true)
        try {
          const trialRes = await fetch('/api/trial-chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              question: q,
              genre: activeProject.genre,
              chapterTitle: activeChapter.title,
              chapterTail: activeChapter.content,
            }),
          })

          if (trialRes.ok) {
            const data = await trialRes.json()
            const newRemaining = typeof data.remaining === 'number' ? Math.max(0, Math.min(data.remaining, MAX_TRIAL_USES)) : Math.max(0, trialRemaining - 1)
            setTrialRemaining(newRemaining)
            const trialOptions = Array.isArray(data.options) ? data.options : miniReply.options
            setChoices(trialOptions)

            appendChat({
              id: `msg-${Date.now()}-a`,
              role: 'assistant',
              content: data.summary || miniReply.summary,
              options: trialOptions,
              receipts: receipts.length > 0 ? receipts : undefined,
              mode: 'gemini',
              createdAt: new Date().toISOString(),
            })
            setStatusMsg(`Đang dùng thử Gemini miễn phí — còn ${newRemaining}/${MAX_TRIAL_USES} lượt. Nhập API key BYOK ở Cài đặt để dùng không giới hạn.`)
            trialSuccess = true
          } else if (trialRes.status === 429) {
            setTrialRemaining(0)
            setStatusMsg(`Bạn đã dùng hết ${MAX_TRIAL_USES} lượt dùng thử miễn phí. Đã chuyển sang Alpha.`)
          } else {
            // Network error or 503 (e.g. running local Vite dev server without Vercel serverless functions)
            setStatusMsg('Không kết nối được serverless function (Dùng local Vite). Đã trả lời bằng Alpha.')
          }
        } catch {
          setStatusMsg('Lỗi mạng khi gọi dùng thử Gemini. Đã trả lời bằng Alpha.')
        } finally {
          setBusy(false)
        }
      }

      if (!trialSuccess) {
        appendChat({
          id: `msg-${Date.now()}-a`,
          role: 'assistant',
          content: miniReply.summary,
          options: miniReply.options,
          receipts: receipts.length > 0 ? receipts : undefined,
          mode: 'mini',
          createdAt: new Date().toISOString(),
        })
        if (!statusMsg || statusMsg.startsWith('Đã trả lời')) {
          setStatusMsg(
            !key && (aiMode === 'gemini' || aiMode === 'auto')
              ? isBasic
                ? 'Câu hỏi cơ bản / thời gian không tốn lượt API. Đã trả lời bằng Alpha.'
                : `Đã dùng AI nội bộ (Alpha) do chưa cấu hình BYOK API key (hoặc hết ${MAX_TRIAL_USES} lượt thử).`
              : 'Đã trả lời bằng Alpha.',
          )
        }
      }
      return
    }

    setBusy(true)
    const res = await draftChapterWithGemini({
      apiKey: key,
      project: activeProject,
      chapterTitle: activeChapter.title,
      instruction: q,
      chapterContent: activeChapter.content,
      taskMode,
    })
    setBusy(false)

    if (!res.ok) {
      appendChat({
        id: `msg-${Date.now()}-a`,
        role: 'assistant',
        content: `Gemini lỗi (${res.error}). ${miniReply.summary}`,
        options: miniReply.options,
        receipts: receipts.length > 0 ? receipts : undefined,
        mode: 'mini',
        createdAt: new Date().toISOString(),
      })
      setStatusMsg(`Fallback Alpha: ${res.error}`)
      return
    }

    appendChat({
      id: `msg-${Date.now()}-a`,
      role: 'assistant',
      content: res.text,
      receipts: receipts.length > 0 ? receipts : undefined,
      mode: 'gemini',
      createdAt: new Date().toISOString(),
    })
    syncGenreSuggestion(activeProject.id, `${activeProject.premise || ''} ${res.text}`)
    setStatusMsg('Đã nhận bản nháp từ Gemini (bấm "+ Chèn vào chương" nếu ưng ý).')
  }
  async function handleExecutePlan() {
    if (!activeProject || !pendingPlan) return
    setFlowPhase('executing')
    const volId = `vol-${Date.now()}`
    const newChapters = pendingPlan.chapterTitles.map((chTitle, idx) => ({
      id: `ch-${Date.now()}-${idx}`,
      title: chTitle,
      content: '',
    }))

    const newVolume = {
      id: volId,
      title: pendingPlan.volumeTitle,
      chapters: newChapters,
    }

    updateProject((p) => ({
      ...p,
      volumes: [...p.volumes, newVolume],
    }))

    const receipts: string[] = [`Đã tạo ${pendingPlan.volumeTitle}`]

    const key = getGeminiApiKey()
    for (const ch of newChapters) {
      setStreamingChapterId(ch.id)
      setActiveChapterId(ch.id)
      let textContent = ''
      if (key) {
        const res = await draftChapterWithGemini({
          apiKey: key,
          project: activeProject,
          chapterTitle: ch.title,
          instruction: pendingPlan.title,
        })
        textContent = res.ok ? res.text : `[Gemini lỗi: ${res.error}]`
      } else {
        textContent = `[Alpha bản nháp cho ${ch.title}]`
      }

      updateProject((p) => ({
        ...p,
        volumes: p.volumes.map((v) => ({
          ...v,
          chapters: v.chapters.map((c) => (c.id === ch.id ? { ...c, content: textContent } : c)),
        })),
      }))
      receipts.push(`Đã thêm ${ch.title}`)
    }

    // Attach receipts to the latest assistant message or append a receipt message
    updateProject((p) => {
      const history = [...(p.chatHistory || [])]
      const lastAssistantIdx = history.map((m) => m.role).lastIndexOf('assistant')
      if (lastAssistantIdx !== -1) {
        history[lastAssistantIdx] = {
          ...history[lastAssistantIdx],
          receipts: [...(history[lastAssistantIdx].receipts || []), ...receipts],
        }
      } else {
        history.push({
          id: `msg-${Date.now()}-receipt`,
          role: 'assistant',
          content: 'Thực thi kế hoạch thành công.',
          receipts,
          mode: 'auto',
          createdAt: new Date().toISOString(),
        })
      }
      return { ...p, chatHistory: history }
    })

    setStreamingChapterId(null)
    setFlowPhase('idle')
    setPendingPlan(null)
    setStatusMsg('Đã hoàn thành thực thi kế hoạch cấu trúc và nội dung tự động.')
  }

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

  function handleCreateProject() {
    const id = `proj-${Date.now()}`
    const preset = GENRE_PRESETS.kich_ban_drama
    const created: StoryProject = {
      id,
      title: `Tác phẩm ${projects.length + 1}`,
      genre: 'kich_ban_drama',
      premise: '',
      styleAnchor: preset.defaultStyleAnchor,
      characterAnchor: '',
      volumes: preset.sampleOutline(`Tác phẩm ${projects.length + 1}`),
      chatHistory: [],
      updatedAt: new Date().toISOString(),
    }
    setProjects((prev) => [created, ...prev])
    setActiveProjectId(id)
    setActiveChapterId(created.volumes[0]?.chapters[0]?.id || '')
  }

  function handleAddVolume() {
    if (!activeProject) return
    const label = GENRE_PRESETS[activeProject.genre].volumeLabel
    const volId = `vol-${Date.now()}`
    const chId = `ch-${Date.now()}`
    updateProject((p) => ({
      ...p,
      volumes: [
        ...p.volumes,
        {
          id: volId,
          title: `${label} ${p.volumes.length + 1}`,
          chapters: [{ id: chId, title: 'Mở đầu', content: '' }],
        },
      ],
    }))
    setActiveChapterId(chId)
    handleSyncResumePoint(0, volId, chId)
  }

  function handleAddChapter(volumeId: string) {
    if (!activeProject) return
    const label = GENRE_PRESETS[activeProject.genre].chapterLabel
    const chId = `ch-${Date.now()}`
    updateProject((p) => ({
      ...p,
      volumes: p.volumes.map((v) =>
        v.id === volumeId
          ? {
              ...v,
              chapters: [
                ...v.chapters,
                { id: chId, title: `${label} ${v.chapters.length + 1}`, content: '' },
              ],
            }
          : v,
      ),
    }))
    setActiveChapterId(chId)
    handleSyncResumePoint(0, volumeId, chId)
  }
  function handleRenameVolume(volumeId: string, title: string) {
    if (!activeProject) return
    updateProject((p) => ({
      ...p,
      volumes: p.volumes.map((v) => (v.id === volumeId ? { ...v, title } : v)),
    }))
  }

  function handleDeleteVolume(volumeId: string) {
    if (!activeProject) return
    if (activeProject.volumes.length <= 1) return

    updateProject((p) => {
      const remainingVolumes = p.volumes.filter((v) => v.id !== volumeId)
      const collapsed = (p.collapsedVolumeIds || []).filter((id) => id !== volumeId)

      let resumePoint = p.resumePoint
      if (resumePoint && resumePoint.volumeId === volumeId) {
        const firstVol = remainingVolumes[0]
        const firstCh = firstVol?.chapters[0]
        if (firstVol && firstCh) {
          resumePoint = {
            ...resumePoint,
            volumeId: firstVol.id,
            chapterId: firstCh.id,
            updatedAt: new Date().toISOString(),
          }
        } else {
          resumePoint = undefined
        }
      }

      return {
        ...p,
        volumes: remainingVolumes,
        collapsedVolumeIds: collapsed,
        resumePoint,
      }
    })

    // If active chapter was in deleted volume, switch active chapter to first valid chapter
    const deletedVol = activeProject.volumes.find((v) => v.id === volumeId)
    const isDeletedVolActive = deletedVol?.chapters.some((c) => c.id === activeChapterId)

    if (isDeletedVolActive) {
      const remainingVolumes = activeProject.volumes.filter((v) => v.id !== volumeId)
      const firstValidCh = remainingVolumes[0]?.chapters[0]
      if (firstValidCh) {
        setActiveChapterId(firstValidCh.id)
        handleSyncResumePoint(0, remainingVolumes[0].id, firstValidCh.id)
      }
    }
  }

  function handleRenameChapter(volumeId: string, chapterId: string, title: string) {
    if (!activeProject) return
    updateProject((p) => ({
      ...p,
      volumes: p.volumes.map((v) =>
        v.id === volumeId
          ? {
              ...v,
              chapters: v.chapters.map((c) => (c.id === chapterId ? { ...c, title } : c)),
            }
          : v,
      ),
    }))
  }

  function handleDeleteChapter(volumeId: string, chapterId: string) {
    if (!activeProject) return
    const totalChapters = activeProject.volumes.reduce(
      (acc, vol) => acc + vol.chapters.length,
      0,
    )
    if (totalChapters <= 1) return

    const allChapters: { volumeId: string; chapterId: string }[] = []
    for (const v of activeProject.volumes) {
      for (const c of v.chapters) {
        allChapters.push({ volumeId: v.id, chapterId: c.id })
      }
    }

    const targetIdx = allChapters.findIndex((item) => item.chapterId === chapterId)

    updateProject((p) => {
      const updatedVolumes = p.volumes.map((v) =>
        v.id === volumeId
          ? {
              ...v,
              chapters: v.chapters.filter((c) => c.id !== chapterId),
            }
          : v,
      )

      const remainingAllChapters: { volumeId: string; chapterId: string }[] = []
      for (const v of updatedVolumes) {
        for (const c of v.chapters) {
          remainingAllChapters.push({ volumeId: v.id, chapterId: c.id })
        }
      }

      let resumePoint = p.resumePoint
      if (resumePoint && resumePoint.chapterId === chapterId) {
        const nextItem =
          remainingAllChapters[targetIdx] ||
          remainingAllChapters[targetIdx - 1] ||
          remainingAllChapters[0]

        if (nextItem) {
          resumePoint = {
            ...resumePoint,
            volumeId: nextItem.volumeId,
            chapterId: nextItem.chapterId,
            updatedAt: new Date().toISOString(),
          }
        } else {
          resumePoint = undefined
        }
      }

      return {
        ...p,
        volumes: updatedVolumes,
        resumePoint,
      }
    })

    if (activeChapterId === chapterId) {
      const remainingChapters = allChapters.filter((item) => item.chapterId !== chapterId)
      const nextItem =
        remainingChapters[targetIdx] ||
        remainingChapters[targetIdx - 1] ||
        remainingChapters[0]

      if (nextItem) {
        setActiveChapterId(nextItem.chapterId)
        handleSyncResumePoint(0, nextItem.volumeId, nextItem.chapterId)
      }
    }
  }


  function handleChapterContentChange(content: string) {
    if (!activeProject || !activeChapter) return
    updateProject((p) => ({
      ...p,
      volumes: p.volumes.map((v) => ({
        ...v,
        chapters: v.chapters.map((c) =>
          c.id === activeChapter.id ? { ...c, content } : c,
        ),
      })),
    }))
    syncGenreSuggestion(activeProject.id, `${activeProject.premise || ''} ${content}`)
  }

  async function handleAutoOutline() {
    if (!activeProject) return
    const preset = GENRE_PRESETS[activeProject.genre]
    if (activeProject.volumes.length > 0) {
      const ok = window.confirm('Tạo khung mới sẽ thay thế cấu trúc hiện tại. Tiếp tục?')
      if (!ok) return
    }
    const key = getGeminiApiKey()
    setBusy(true)
    if (key) {
      const res = await generateOutlineWithGemini({
        apiKey: key,
        project: activeProject,
        preset,
      })
      setBusy(false)
      if (res.ok) {
        updateProject((p) => ({ ...p, volumes: res.volumes }))
        setActiveChapterId(res.volumes[0]?.chapters[0]?.id || '')
        setStatusMsg('Đã sinh khung bằng Gemini BYOK.')
        return
      }
      setStatusMsg(`Fallback Alpha: ${res.error}`)
    } else {
      setBusy(false)
      setStatusMsg('Đang dùng Alpha (chưa có Gemini API key).')
    }
    const fallback = preset.sampleOutline(activeProject.title)
    updateProject((p) => ({ ...p, volumes: fallback }))
    setActiveChapterId(fallback[0]?.chapters[0]?.id || '')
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
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${activeProject.title.toLowerCase().replace(/\s+/g, '-')}-storyboard.md`
    a.click()
    URL.revokeObjectURL(url)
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
    const blob = new Blob([fullMd], { type: 'text/markdown;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${activeProject.title.toLowerCase().replace(/\s+/g, '-')}-audit.md`
    a.click()
    URL.revokeObjectURL(url)
    setStatusMsg('Đã xuất file phân tích (.md).')
  }

  function handleExportBackup() {
    if (!activeProject) return
    const json = exportProjectJson(activeProject)
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    const date = new Date().toISOString().slice(0, 10)
    const slug = activeProject.title
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'tac-pham'
    a.href = url
    a.download = `${slug}-${date}.json`
    a.click()
    URL.revokeObjectURL(url)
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
    return { ok: true }
  }

  function handleResetAll() {
    const seed = resetAllLocalData()
    setProjects(seed)
    setActiveProjectId(seed[0].id)
    setActiveChapterId(seed[0].volumes[0]?.chapters[0]?.id || '')
  }

  const wordCount = (activeChapter?.content || '').trim()
    ? (activeChapter?.content || '').trim().split(/\s+/).length
    : 0

  return (
    <div className="studio-shell">
      <TopHeader
        projects={projects}
        activeProject={activeProject}
        busy={busy}
        statusMsg={statusMsg}
        onSelectProject={(id) => {
          setActiveProjectId(id)
          const nextProj = projects.find((p) => p.id === id)
          setActiveChapterId(nextProj?.volumes[0]?.chapters[0]?.id || '')
        }}
        onCreateProject={handleCreateProject}
        onExportStoryboard={handleExportStoryboard}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {!activeProject && (
        <main className="three-col">
          <div className="empty-hint" style={{ padding: '40px', textAlign: 'center' }}>
            Chưa có tác phẩm nào. Hãy tạo mới hoặc nhập từ file.
          </div>
        </main>
      )}

      {activeProject && (
        <main className="three-col">
          <TreeSidebar
            project={activeProject}
            activeChapterId={activeChapter?.id}
            activeChapterTitle={activeChapter?.title}
            streamingChapterId={streamingChapterId}
            leftTab={leftTab}
            chapterNote={activeChapter ? prefs.chapterNotes?.[activeChapter.id] || '' : ''}
            busy={busy}
            collapsedVolumeIds={activeProject.collapsedVolumeIds || []}
            onToggleVolumeCollapse={handleToggleVolumeCollapse}
            onResumeLastPoint={handleResumeLastPoint}
            onGenreChange={(genre) => updateProject((p) => ({ ...p, genre, genreLocked: true, suggestedGenre: undefined }))}
            onApplySuggestedGenre={(genre) => updateProject((p) => ({ ...p, genre, suggestedGenre: undefined }))}
            onDismissSuggestedGenre={() => updateProject((p) => ({ ...p, genreLocked: true, suggestedGenre: undefined }))}
            onSelectTab={setLeftTab}
            onSelectChapter={(chId) => {
              setActiveChapterId(chId)
              let targetVolId: string | undefined
              for (const v of activeProject.volumes) {
                if (v.chapters.some((c) => c.id === chId)) {
                  targetVolId = v.id
                  break
                }
              }
              handleSyncResumePoint(0, targetVolId, chId)
            }}
            onAddVolume={handleAddVolume}
            onAddChapter={handleAddChapter}
            onAutoOutline={() => void handleAutoOutline()}
            onPremiseChange={(premise) => updateProject((p) => ({ ...p, premise }))}
            onChapterNoteChange={(val) => {
              if (!activeChapter) return
              setPrefs((prev) => ({
                ...prev,
                chapterNotes: {
                  ...(prev.chapterNotes || {}),
                  [activeChapter.id]: val,
                },
              }))
            }}
            onRenameVolume={handleRenameVolume}
            onDeleteVolume={handleDeleteVolume}
            onRenameChapter={handleRenameChapter}
            onDeleteChapter={handleDeleteChapter}
          />

          <section className="col-editor">
            {/* Bỏ nút chuyển mode Chia đôi / Viết / Chat cũ */}

            <ReviewPlanPanel
              flowPhase={flowPhase}
              pendingPlan={pendingPlan}
              busy={busy}
              gammaUnlocked={gammaReadiness?.unlocked ?? false}
              gammaReasons={gammaReadiness?.reasons ?? []}
              onChangePlan={(next) => setPendingPlan(next)}
              onExecute={() => void handleExecutePlan()}
              onCancel={() => {
                setFlowPhase('idle')
                setPendingPlan(null)
              }}
            />

            <div className="editor-meta">
              <input
                className="title-input"
                value={activeProject.title}
                onChange={(e) => updateProject((p) => ({ ...p, title: e.target.value }))}
                placeholder="Tên tác phẩm"
              />
              <span className="muted">
                {gammaReadiness
                  ? gammaReadiness.unlocked
                    ? 'Gamma: Sẵn sàng'
                    : `Gamma: ${gammaReadiness.auditCount}/10 chốt • ${gammaReadiness.chaptersWithDraft}/2 cảnh`
                  : ''}
              </span>
              <span className="muted">{wordCount} từ</span>
            </div>
            <textarea
              className="editor-area"
              style={{ flex: 1, maxHeight: 'none', height: '100%', minHeight: '300px', paddingBottom: '40px' }}
              value={activeChapter?.content || ''}
              onChange={(e) => handleChapterContentChange(e.target.value)}
              placeholder="Viết truyện chữ hoặc kịch bản cảnh tại đây..."
            />

            <ChatComposer
              messages={activeProject.chatHistory || []}
              promptInput={promptInput}
              aiMode={aiMode}
              busy={busy}
              enterToSend={prefs.enterToSend}
              historyOpen={historyOpen}
              activeChapterTitle={activeChapter?.title}
              onToggleHistory={() => setHistoryOpen((v) => !v)}
              onPromptChange={setPromptInput}
              onModeChange={setAiMode}
              onSend={() => void handleSendPrompt()}
              onSendPromptText={(text) => {
                if (busy) return
                void handleSendPrompt(text)
              }}
              onInsertToChapter={(text) =>
                handleChapterContentChange(
                  activeChapter?.content
                    ? `${activeChapter.content}\n\n${text}`
                    : text,
                )
              }
              onClearHistory={() => updateProject((p) => ({ ...p, chatHistory: [] }))}
              onSelectOption={handleSelectOption}
              onImportTextFile={(f) => void handleFileImport(f)}
            />

            {storyboardMd && (
              <details className="storyboard-preview">
                <summary>Xem nhanh Storyboard Markdown vừa xuất</summary>
                <pre>{storyboardMd}</pre>
              </details>
            )}
          </section>

          <aside className="col-ai">
            <div style={{ marginBottom: '10px' }}>
              <button
                type="button"
                className="action-btn"
                style={{ width: '100%', padding: '8px', background: 'var(--accent-color, #4f46e5)', color: '#fff', border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 600 }}
                onClick={handleExtractCharacterSuggestions}
              >
                Trích gợi ý nhân vật
              </button>
            </div>
            <CharacterPanel
              styleAnchor={activeProject.styleAnchor}
              characterAnchor={activeProject.characterAnchor}
              auditCount={(activeProject.analyticsLog || []).length}
              characterSuggestions={activeProject.characterSuggestions || []}
              onStyleAnchorChange={(val) => updateProject((p) => ({ ...p, styleAnchor: val }))}
              onCharacterAnchorChange={(val) => updateProject((p) => ({ ...p, characterAnchor: val }))}
              onOpenPersonalAi={() => setSettingsOpen(true)}
              onUpdateSuggestionStatus={handleUpdateCharacterSuggestion}
            />

            <div className="choices">
              {choices.map((c, i) => (
                <button
                  key={i}
                  type="button"
                  className="choice-btn"
                  onClick={() =>
                    handleChapterContentChange(
                      activeChapter?.content ? `${activeChapter.content}\n\n${c}` : c,
                    )
                  }
                >
                  {c}
                </button>
              ))}
            </div>
          </aside>
        </main>
      )}
      <ImportPreviewModal
        preview={importPreview}
        onConfirm={handleConfirmImportProject}
        onCancel={() => setImportPreview(null)}
      />



      <SettingsPanel
        open={settingsOpen}
        enterToSend={prefs.enterToSend}
        projectTitle={activeProject?.title}
        analyticsLog={activeProject?.analyticsLog}
        onExportAuditMd={handleExportAuditMd}
        onToggleEnterToSend={(val) => setPrefs((prev) => ({ ...prev, enterToSend: val }))}
        onExportBackup={handleExportBackup}
        onImportBackup={handleImportBackup}
        onResetAll={handleResetAll}
        onClose={() => setSettingsOpen(false)}
      />
    </div>
  )
}


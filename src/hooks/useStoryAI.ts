import { useEffect, useState, type Dispatch, type SetStateAction } from 'react'
import type { ChapterNode, ChatMessage, ChoiceAuditEntry, StoryProject } from '../types'
import { GENRE_PRESETS } from '../services/genrePresets'
import { getGeminiApiKey } from '../services/geminiClient'
import { draftChapterWithGemini, type AiTaskMode } from '../services/geminiClient'
import { buildMiniChatReply, isBasicMiniQuestion } from '../services/genrePresets'
import { betaExtractCharacterSuggestions } from '../services/miniRouter'
import { sanitizeIdeaInput } from '../services/miniRouter'

export const MAX_TRIAL_USES = 5

const STATUS_QUERY_RE = /^(thống kê|tình trạng|bao nhiêu chương|bao nhiêu từ|tiến độ|cấu trúc hiện tại)/i
const APP_FEATURE_QUERY_RE = /^(hướng dẫn|tính năng|app làm được gì|byokait là gì|cách dùng)/i

export type PendingPlan = {
  title: string
  volumeTitle: string
  chapterTitles: string[]
}

type FlowStateResult = {
  historyOpen: boolean
  flowPhase: 'idle' | 'review'
  pendingPlan: PendingPlan | null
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

interface UseStoryAIParams {
  activeProject: StoryProject | undefined
  activeChapter: ChapterNode | undefined
  updateProject: (updater: (p: StoryProject) => StoryProject) => void
  syncGenreSuggestion: (projectId: string, text: string) => void
  handleChapterContentChange: (content: string) => void
  setActiveChapterId: Dispatch<SetStateAction<string>>
  statusMsg: string
  setStatusMsg: Dispatch<SetStateAction<string>>
}

export function useStoryAI({
  activeProject,
  activeChapter,
  updateProject,
  syncGenreSuggestion,
  handleChapterContentChange,
  setActiveChapterId,
  statusMsg,
  setStatusMsg,
}: UseStoryAIParams) {
  const [promptInput, setPromptInput] = useState('')
  const [aiMode, setAiMode] = useState<'auto' | 'mini' | 'gemini'>('auto')
  const [choices, setChoices] = useState<string[]>([])
  const [initialFlow] = useState<FlowStateResult>(() => loadFlowState())
  const [historyOpen, setHistoryOpen] = useState(initialFlow.historyOpen)
  const [flowPhase, setFlowPhase] = useState<'idle' | 'review' | 'executing'>(initialFlow.flowPhase)
  const [pendingPlan, setPendingPlan] = useState<PendingPlan | null>(initialFlow.pendingPlan)
  const [streamingChapterId, setStreamingChapterId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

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
      localStorage.setItem(
        'byokait_trial_remaining',
        String(Math.max(0, Math.min(trialRemaining, MAX_TRIAL_USES))),
      )
    } catch {}
  }, [trialRemaining])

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

  function appendChat(msg: ChatMessage) {
    updateProject((p) => ({
      ...p,
      chatHistory: [...(p.chatHistory || []), msg],
    }))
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
        chapterTitles:
          miniReply.options.length > 0
            ? miniReply.options
            : [`${preset.chapterLabel} 1`, `${preset.chapterLabel} 2`],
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
            const newRemaining =
              typeof data.remaining === 'number'
                ? Math.max(0, Math.min(data.remaining, MAX_TRIAL_USES))
                : Math.max(0, trialRemaining - 1)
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
            setStatusMsg(
              `Đang dùng thử Gemini miễn phí — còn ${newRemaining}/${MAX_TRIAL_USES} lượt. Nhập API key BYOK ở Cài đặt để dùng không giới hạn.`,
            )
            trialSuccess = true
          } else if (trialRes.status === 429) {
            setTrialRemaining(0)
            setStatusMsg(
              `Bạn đã dùng hết ${MAX_TRIAL_USES} lượt dùng thử miễn phí. Đã chuyển sang Alpha.`,
            )
          } else {
            setStatusMsg(
              'Không kết nối được serverless function (Dùng local Vite). Đã trả lời bằng Alpha.',
            )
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

  return {
    promptInput,
    setPromptInput,
    aiMode,
    setAiMode,
    choices,
    setChoices,
    historyOpen,
    setHistoryOpen,
    flowPhase,
    setFlowPhase,
    pendingPlan,
    setPendingPlan,
    streamingChapterId,
    busy,
    trialRemaining,
    appendChat,
    handleUpdateCharacterSuggestion,
    handleExtractCharacterSuggestions,
    handleSelectOption,
    handleSendPrompt,
    handleExecutePlan,
  }
}
import { useEffect, useMemo, useState } from 'react'
import { ChatComposer } from './components/ChatComposer'
import { SettingsPanel } from './components/SettingsPanel'

import { TopHeader } from './components/TopHeader'
import { CharacterPanel } from './components/CharacterPanel'
import {
  buildMiniChatReply,
  GENRE_PRESETS,
} from './services/genrePresets'
import {
  draftChapterWithGemini,
  generateOutlineWithGemini,
  getGeminiApiKey,
} from './services/geminiClient'
import {
  exportBackupJson,
  importBackupJson,
  loadPrefs,
  loadProjects,
  resetAllLocalData,
  savePrefs,
  saveProjects,
} from './services/storage'
import {
  buildPanelsFromChapter,
  formatStoryboardMarkdown,
} from './services/storyboardExporter'
import type { ChatMessage, ChoiceAuditEntry, GenreKey, StoryProject } from './types'
import { parseTextToStructure, type ImportPreview } from './services/fileImporter'
import './index.css'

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
  const [centerMode, setCenterMode] = useState<'split' | 'write' | 'chat'>('split')
  const [busy, setBusy] = useState(false)
  const [statusMsg, setStatusMsg] = useState('')
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null)
  const [storyboardMd, setStoryboardMd] = useState('')

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) || projects[0],
    [projects, activeProjectId],
  )

  const activeChapter = useMemo(() => {
    if (!activeProject) return undefined
    for (const v of activeProject.volumes) {
      const found = v.chapters.find((c) => c.id === activeChapterId)
      if (found) return found
    }
    return activeProject.volumes[0]?.chapters[0]
  }, [activeProject, activeChapterId])

  useEffect(() => {
    saveProjects(projects)
  }, [projects])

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

  function appendChat(msg: ChatMessage) {
    updateProject((p) => ({
      ...p,
      chatHistory: [...(p.chatHistory || []), msg],
    }))
  }

  function handleSelectOption(messageId: string, option: string) {
    if (!activeProject || !activeChapter) return
    const history = activeProject.chatHistory || []
    const targetMsg = history.find((m) => m.id === messageId)
    if (targetMsg?.selectedOption === option) return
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
        m.id === messageId ? { ...m, selectedOption: option } : m,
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
    const q = promptToSend.trim()
    if (customPrompt === undefined) {
      setPromptInput('')
    }

    appendChat({
      id: `msg-${Date.now()}-u`,
      role: 'user',
      content: q,
      mode: aiMode,
      createdAt: new Date().toISOString(),
    })

    const miniReply = buildMiniChatReply({
      question: q,
      project: activeProject,
      chapterTitle: activeChapter.title,
      chapterTail: activeChapter.content,
      recentAudit: activeProject.analyticsLog,
    })
    setChoices(miniReply.options)

    const key = getGeminiApiKey()
    const useGemini = aiMode === 'gemini' || (aiMode === 'auto' && Boolean(key))

    if (!useGemini || !key) {
      appendChat({
        id: `msg-${Date.now()}-a`,
        role: 'assistant',
        content: miniReply.summary,
        options: miniReply.options,
        mode: 'mini',
        createdAt: new Date().toISOString(),
      })
      setStatusMsg(
        aiMode === 'gemini' && !key
          ? 'Chưa có Gemini API key — đã trả lời bằng AI mini.'
          : 'AI mini đã phản hồi theo thể loại & ngữ cảnh chương.',
      )
      return
    }

    setBusy(true)
    const res = await draftChapterWithGemini({
      apiKey: key,
      project: activeProject,
      chapterTitle: activeChapter.title,
      instruction: q,
    })
    setBusy(false)

    if (!res.ok) {
      appendChat({
        id: `msg-${Date.now()}-a`,
        role: 'assistant',
        content: `Gemini lỗi (${res.error}). ${miniReply.summary}`,
        options: miniReply.options,
        mode: 'mini',
        createdAt: new Date().toISOString(),
      })
      setStatusMsg(`Fallback AI mini: ${res.error}`)
      return
    }

    appendChat({
      id: `msg-${Date.now()}-a`,
      role: 'assistant',
      content: res.text,
      mode: 'gemini',
      createdAt: new Date().toISOString(),
    })
    setStatusMsg('Đã nhận bản nháp từ Gemini (bấm "+ Chèn vào chương" nếu ưng ý).')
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
      setStatusMsg(`Fallback AI mini: ${res.error}`)
    } else {
      setBusy(false)
      setStatusMsg('Đang dùng AI mini (chưa có Gemini API key).')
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
    setStatusMsg('Đã xuất Storyboard (.md).')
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
    const json = exportBackupJson(projects, prefs)
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    const date = new Date().toISOString().slice(0, 10)
    a.href = url
    a.download = `byokait-backup-${date}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  function handleImportBackup(rawJson: string) {
    const res = importBackupJson(rawJson)
    if (!res.ok) return res
    setProjects(res.payload.projects)
    setPrefs(res.payload.preferences)
    const first = res.payload.projects[0]
    setActiveProjectId(first.id)
    setActiveChapterId(first.volumes[0]?.chapters[0]?.id || '')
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
        onImportTextFile={(f) => void handleFileImport(f)}
        onExportStoryboard={handleExportStoryboard}
        onOpenSettings={() => setSettingsOpen(true)}
        onCritiqueScene={() => {
          if (!activeChapter) return
          void handleSendPrompt(
            `Phản biện cảnh "${activeChapter.title}": kiểm tra lỗ hổng logic, tính nhất quán của nhân vật và gợi ý cải thiện nhịp cảnh.`,
          )
        }}
      />

      {activeProject && (
        <main className="three-col">
          <aside className="col-tree">
            <select
              value={activeProject.genre}
              onChange={(e) =>
                updateProject((p) => ({ ...p, genre: e.target.value as GenreKey }))
              }
            >
              {Object.values(GENRE_PRESETS).map((g) => (
                <option key={g.key} value={g.key}>{g.label}</option>
              ))}
            </select>
            <div className="left-tabs" style={{ display: 'flex', gap: '6px', margin: '8px 0' }}>
              <button
                type="button"
                className={`text-btn ${leftTab === 'structure' ? 'active' : ''}`}
                onClick={() => setLeftTab('structure')}
                style={{ flex: 1, padding: '6px', background: leftTab === 'structure' ? 'rgba(255,255,255,0.1)' : 'transparent', borderRadius: '4px' }}
              >
                Cấu trúc
              </button>
              <button
                type="button"
                className={`text-btn ${leftTab === 'notes' ? 'active' : ''}`}
                onClick={() => setLeftTab('notes')}
                style={{ flex: 1, padding: '6px', background: leftTab === 'notes' ? 'rgba(255,255,255,0.1)' : 'transparent', borderRadius: '4px' }}
              >
                Ghi chú
              </button>
            </div>

            {leftTab === 'structure' ? (
              <>
                <div style={{ display: 'flex', gap: '6px', marginBottom: '8px' }}>
                  <button type="button" className="full-btn" onClick={handleAddVolume} style={{ flex: 1 }}>
                    + Thêm {GENRE_PRESETS[activeProject.genre].volumeLabel}
                  </button>
                  <button type="button" className="full-btn" onClick={() => void handleAutoOutline()} style={{ flex: 1 }}>
                    Khung
                  </button>
                </div>
                <div className="tree-list">
                  {activeProject.volumes.map((vol) => (
                    <div key={vol.id} className="vol-block">
                      <div className="vol-row">
                        <span>{vol.title}</span>
                        <button type="button" onClick={() => handleAddChapter(vol.id)}>+</button>
                      </div>
                      {vol.chapters.map((ch) => (
                        <button
                          key={ch.id}
                          type="button"
                          className={`ch-item ${activeChapter?.id === ch.id ? 'active' : ''}`}
                          onClick={() => setActiveChapterId(ch.id)}
                        >
                          {ch.title}
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="notes-panel" style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '8px' }}>
                <label className="field-label">
                  Tiền đề tác phẩm (Premise)
                  <textarea
                    rows={4}
                    value={activeProject.premise}
                    onChange={(e) => updateProject((p) => ({ ...p, premise: e.target.value }))}
                    placeholder="Nhập tiền đề, cốt truyện chung..."
                    style={{ width: '100%', resize: 'vertical', background: 'rgba(0,0,0,0.2)', color: 'inherit', border: '1px solid rgba(255,255,255,0.15)', borderRadius: '4px', padding: '8px' }}
                  />
                </label>
                {activeChapter && (
                  <label className="field-label">
                    Ghi chú chương: {activeChapter.title}
                    <textarea
                      rows={6}
                      value={prefs.chapterNotes?.[activeChapter.id] || ''}
                      onChange={(e) => {
                        const val = e.target.value
                        setPrefs((prev) => ({
                          ...prev,
                          chapterNotes: {
                            ...(prev.chapterNotes || {}),
                            [activeChapter.id]: val,
                          },
                        }))
                      }}
                      placeholder="Ghi chú riêng cho chương này..."
                      style={{ width: '100%', resize: 'vertical', background: 'rgba(0,0,0,0.2)', color: 'inherit', border: '1px solid rgba(255,255,255,0.15)', borderRadius: '4px', padding: '8px' }}
                    />
                  </label>
                )}
              </div>
            )}
          </aside>

          <section className="col-editor">
            <div className="center-mode-bar" style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
              <button
                type="button"
                className={`text-btn ${centerMode === 'split' ? 'active' : ''}`}
                onClick={() => setCenterMode('split')}
                style={{ padding: '4px 10px', background: centerMode === 'split' ? 'rgba(255,255,255,0.15)' : 'transparent', borderRadius: '4px' }}
              >
                Chia đôi
              </button>
              <button
                type="button"
                className={`text-btn ${centerMode === 'write' ? 'active' : ''}`}
                onClick={() => setCenterMode('write')}
                style={{ padding: '4px 10px', background: centerMode === 'write' ? 'rgba(255,255,255,0.15)' : 'transparent', borderRadius: '4px' }}
              >
                Viết
              </button>
              <button
                type="button"
                className={`text-btn ${centerMode === 'chat' ? 'active' : ''}`}
                onClick={() => setCenterMode('chat')}
                style={{ padding: '4px 10px', background: centerMode === 'chat' ? 'rgba(255,255,255,0.15)' : 'transparent', borderRadius: '4px' }}
              >
                Chat
              </button>
            </div>

            {(centerMode === 'split' || centerMode === 'write') && (
              <>
                <div className="editor-meta">
                  <input
                    className="title-input"
                    value={activeProject.title}
                    onChange={(e) => updateProject((p) => ({ ...p, title: e.target.value }))}
                    placeholder="Tên tác phẩm"
                  />
                  <span className="muted">{wordCount} từ</span>
                </div>
                <textarea
                  className="editor-area"
                  value={activeChapter?.content || ''}
                  onChange={(e) => handleChapterContentChange(e.target.value)}
                  placeholder="Viết truyện chữ hoặc kịch bản cảnh tại đây..."
                />
              </>
            )}

            {(centerMode === 'split' || centerMode === 'chat') && (
              <ChatComposer
                messages={activeProject.chatHistory || []}
                promptInput={promptInput}
                aiMode={aiMode}
                busy={busy}
                enterToSend={prefs.enterToSend}
                onPromptChange={setPromptInput}
                onModeChange={setAiMode}
                onSend={() => void handleSendPrompt()}
                onInsertToChapter={(text) =>
                  handleChapterContentChange(
                    activeChapter?.content
                      ? `${activeChapter.content}\n\n${text}`
                      : text,
                  )
                }
                onClearHistory={() => updateProject((p) => ({ ...p, chatHistory: [] }))}
                onSelectOption={handleSelectOption}
              />
            )}

            {storyboardMd && (
              <details className="storyboard-preview">
                <summary>Xem nhanh Storyboard Markdown vừa xuất</summary>
                <pre>{storyboardMd}</pre>
              </details>
            )}
          </section>

          <aside className="col-ai">
            <CharacterPanel
              styleAnchor={activeProject.styleAnchor}
              characterAnchor={activeProject.characterAnchor}
              auditCount={(activeProject.analyticsLog || []).length}
              onStyleAnchorChange={(val) => updateProject((p) => ({ ...p, styleAnchor: val }))}
              onCharacterAnchorChange={(val) => updateProject((p) => ({ ...p, characterAnchor: val }))}
              onOpenPersonalAi={() => setSettingsOpen(true)}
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

            <div className="audit-box">
              <div className="col-head">
                <strong>Rút kinh nghiệm ({(activeProject.analyticsLog || []).length})</strong>
                <button
                  type="button"
                  className="text-btn"
                  onClick={handleExportAuditMd}
                >
                  Xuất .md
                </button>
              </div>

              {(activeProject.analyticsLog || []).slice(0, 5).map((entry) => (
                <div key={entry.id} className="audit-item">
                  <div className="audit-meta">{entry.chapterTitle}</div>
                  <div>✓ {entry.selectedOption}</div>
                </div>
              ))}
            </div>
          </aside>
        </main>
      )}

      {importPreview && (
        <div className="modal-backdrop">
          <div className="modal-card">
            <h3>Xác nhận nhập tác phẩm từ file</h3>
            <p><strong>Tên file:</strong> {importPreview.fileName}</p>
            <p><strong>Tên tác phẩm gợi ý:</strong> {importPreview.suggestedTitle}</p>
            <p><strong>Tổng số:</strong> {importPreview.volumes.length} Tập / {importPreview.totalChapters} Chương</p>
            {importPreview.warning && (
              <p className="warning-text" style={{ color: '#e67e22', fontWeight: 500 }}>
                ⚠️ {importPreview.warning}
              </p>
            )}
            <div className="preview-volumes-summary" style={{ maxHeight: '180px', overflowY: 'auto', margin: '12px 0', padding: '8px', background: 'rgba(255,255,255,0.03)', borderRadius: '6px' }}>
              {importPreview.volumes.map((vol, vIdx) => (
                <div key={vIdx} style={{ fontSize: '13px', marginBottom: '6px' }}>
                  <strong>{vol.title}</strong> ({vol.chapters.length} chương)
                </div>
              ))}
            </div>
            <div className="modal-actions" style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '16px' }}>
              <button type="button" onClick={() => setImportPreview(null)}>Hủy</button>
              <button type="button" className="primary-btn" onClick={handleConfirmImportProject}>Tạo tác phẩm mới</button>
            </div>
          </div>
        </div>
      )}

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

export default App
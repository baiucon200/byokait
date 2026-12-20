import { useEffect, useMemo, useState } from 'react'
import { ChatComposer } from './components/ChatComposer'
import { SettingsPanel } from './components/SettingsPanel'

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
  const [storyboardMd, setStoryboardMd] = useState('')
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null)
  const [isDraggingFile, setIsDraggingFile] = useState(false)
  const [statusMsg, setStatusMsg] = useState('')
  const [busy, setBusy] = useState(false)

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
const auditStats = useMemo(() => {
    const log = activeProject?.analyticsLog || []
    const counts = { A: 0, B: 0, C: 0, Khac: 0 }
    for (const entry of log) {
      const m = entry.selectedOption.trim().match(/^([ABC])[.)\s]/i)
      if (m) counts[m[1].toUpperCase() as 'A' | 'B' | 'C']++
      else counts.Khac++
    }
    const total = log.length
    const pct = (n: number) => (total === 0 ? 0 : Math.round((n / total) * 100))
    return {
      total,
      items: [
        { label: 'A', count: counts.A, pct: pct(counts.A) },
        { label: 'B', count: counts.B, pct: pct(counts.B) },
        { label: 'C', count: counts.C, pct: pct(counts.C) },
        ...(counts.Khac > 0
          ? [{ label: 'Khác', count: counts.Khac, pct: pct(counts.Khac) }]
          : []),
      ],
    }
  }, [activeProject?.analyticsLog])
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

  async function handleSendPrompt() {
    if (!activeProject || !activeChapter || !promptInput.trim()) return
    const q = promptInput.trim()
    setPromptInput('')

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
      <header className="studio-header">
        <div className="brand">
          <strong>BYOKAIT</strong>
          {activeProject && (
            <select
              value={activeProject.id}
              onChange={(e) => {
                setActiveProjectId(e.target.value)
                const nextProj = projects.find((p) => p.id === e.target.value)
                setActiveChapterId(nextProj?.volumes[0]?.chapters[0]?.id || '')
              }}
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>{p.title}</option>
              ))}
            </select>
          )}
          <button type="button" onClick={handleCreateProject}>+ Tác phẩm</button>
        </div>
        <div className="header-actions">
          <span className="status-pill">{busy ? 'Đang xử lý...' : statusMsg || 'Local-first'}</span>
          <button type="button" onClick={handleExportStoryboard}>Xuất Storyboard (.md)</button>
          <button type="button" onClick={() => setSettingsOpen(true)}>Cài đặt</button>
        </div>
      </header>

      {activeProject && (
        <main className="three-col">
          <aside className="col-tree">
            <div className="col-head">
              <strong>Cấu trúc</strong>
              <button type="button" onClick={handleAutoOutline}>⚡ Khung</button>
            </div>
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
            <button type="button" className="full-btn" onClick={handleAddVolume}>
              + Thêm {GENRE_PRESETS[activeProject.genre].volumeLabel}
            </button>
            <div
              className={`drop-zone ${isDraggingFile ? 'drag-over' : ''}`}
              onDragOver={(e) => {
                e.preventDefault()
                setIsDraggingFile(true)
              }}
              onDragLeave={() => setIsDraggingFile(false)}
              onDrop={(e) => {
                e.preventDefault()
                setIsDraggingFile(false)
                const f = e.dataTransfer.files?.[0]
                if (f) void handleFileImport(f)
              }}
            >
              <span>Kéo-thả file .txt/.md tự phân tập/chương</span>
              <input
                type="file"
                accept=".txt,.md"
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  if (f) void handleFileImport(f)
                  e.target.value = ''
                }}
              />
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
          </aside>

          <section className="col-editor">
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

            {storyboardMd && (
              <details className="storyboard-preview">
                <summary>Xem nhanh Storyboard Markdown vừa xuất</summary>
                <pre>{storyboardMd}</pre>
              </details>
            )}
          </section>

          <aside className="col-ai">
            <div className="col-head">
              <strong>AI & Anchor</strong>
            </div>
            <label className="field-label">
              Style Anchor (vẽ tranh)
              <input
                value={activeProject.styleAnchor}
                onChange={(e) => updateProject((p) => ({ ...p, styleAnchor: e.target.value }))}
              />
            </label>
            <label className="field-label">
              Character Anchor (giữ mặt)
              <input
                value={activeProject.characterAnchor}
                onChange={(e) =>
                  updateProject((p) => ({ ...p, characterAnchor: e.target.value }))
                }
              />
            </label>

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
                  onClick={() => {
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
                  }}
                >
                  Xuất .md
                </button>
              </div>
              {auditStats.total > 0 && (
                <div className="audit-stats">
                  {auditStats.items.map((item) => (
                    <div key={item.label} className="audit-stat-row">
                      <div className="audit-stat-label">
                        <span>{item.label}</span>
                        <span>
                          {item.count} ({item.pct}%)
                        </span>
                      </div>
                      <div className="audit-stat-track">
                        <div
                          className="audit-stat-fill"
                          style={{ width: `${item.pct}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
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
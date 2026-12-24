import { useState } from 'react'
import type { StoryProject } from './types'
import { ChatComposer } from './components/ChatComposer'
import { SettingsPanel } from './components/SettingsPanel'
import { TopHeader } from './components/TopHeader'
import { TreeSidebar } from './components/TreeSidebar'
import { ReviewPlanPanel } from './components/ReviewPlanPanel'
import { ImportPreviewModal } from './components/ImportPreviewModal'
import {
  generateOutlineWithGemini,
  getGeminiApiKey,
} from './services/geminiClient'
import { GENRE_PRESETS } from './services/genrePresets'

import { useStoryExportImport } from './hooks/useStoryExportImport'
import { useStoryWorkspace } from './hooks/useStoryWorkspace'
import { useStoryAI } from './hooks/useStoryAI'
import './index.css'

export function App() {
  const [statusMsg, setStatusMsg] = useState('')
  const {
    projects,
    setProjects,
    prefs,
    setPrefs,
    setActiveProjectId,
    activeChapterId,
    setActiveChapterId,
    leftTab,
    setLeftTab,
    activeProject,
    activeChapter,
    syncGenreSuggestion,
    updateProject,
    handleToggleVolumeCollapse,
    handleCreateProject,
    handleAddVolume,
    handleAddChapter,
    handleRenameVolume,
    handleDeleteVolume,
    handleRenameChapter,
    handleDeleteChapter,
    handleChapterContentChange,
    handleResetAll,
  } = useStoryWorkspace({ setStatusMsg })

  const [settingsOpen, setSettingsOpen] = useState(false)

  const {
    promptInput,
    setPromptInput,
    aiMode,
    setAiMode,
    flowPhase,
    setFlowPhase,
    pendingPlan,
    setPendingPlan,
    streamingChapterId,
    busy,
    handleSelectOption,
    handleSendPrompt,
    handleExecutePlan,
  } = useStoryAI({
    activeProject,
    activeChapter,
    updateProject,
    syncGenreSuggestion,
    handleChapterContentChange,
    setActiveChapterId,
    statusMsg,
    setStatusMsg,
  })

  const {
    importPreview,
    setImportPreview,
    handleConfirmImportProject,
    handleExportStoryboard,
    handleExportAuditMd,
    handleExportBackup,
    handleImportBackup,
  } = useStoryExportImport({
    activeProject,
    activeChapter: activeChapter || null,
    setProjects,
    setActiveProjectId,
    setActiveChapterId,
    setStatusMsg,
  })

  async function handleAutoOutline() {
    if (!activeProject) return
    const preset = GENRE_PRESETS[activeProject.genre]
    if (activeProject.volumes.length > 0) {
      const ok = window.confirm('Tạo khung mới sẽ thay thế cấu trúc hiện tại. Tiếp tục?')
      if (!ok) return
    }
    const key = getGeminiApiKey()
    if (key) {
      const res = await generateOutlineWithGemini({
        apiKey: key,
        project: activeProject,
        preset,
      })
      if (res.ok) {
        updateProject((p) => ({ ...p, volumes: res.volumes }))
        setActiveChapterId(res.volumes[0]?.chapters[0]?.id || '')
        setStatusMsg('Đã sinh khung bằng Gemini BYOK.')
        return
      }
      setStatusMsg(`Fallback Alpha: ${res.error}`)
    } else {
      setStatusMsg('Đang dùng Alpha (chưa có Gemini API key).')
    }
    const fallback = preset.sampleOutline(activeProject.title)
    updateProject((p) => ({ ...p, volumes: fallback }))
    setActiveChapterId(fallback[0]?.chapters[0]?.id || '')
  }

  return (
    <div className="flex flex-col h-screen bg-slate-950 text-slate-100 select-none overflow-hidden font-sans">
      <TopHeader
        projects={projects}
        activeProject={activeProject}
        busy={busy}
        statusMsg={statusMsg}
        onSelectProject={setActiveProjectId}
        onCreateProject={handleCreateProject}
        onExportStoryboard={handleExportStoryboard}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <div className="flex flex-1 overflow-hidden">
        <TreeSidebar
          project={activeProject || (projects[0] as StoryProject)}
          activeChapterId={activeChapterId}
          activeChapterTitle={activeChapter?.title}
          streamingChapterId={streamingChapterId}
          leftTab={leftTab}
          chapterNote={prefs.chapterNotes?.[activeChapterId || ''] || ''}
          busy={busy}
          collapsedVolumeIds={activeProject?.collapsedVolumeIds}
          onToggleVolumeCollapse={handleToggleVolumeCollapse}
          onGenreChange={(genre) => updateProject((p) => ({ ...p, genre }))}
          onSelectTab={setLeftTab}
          onSelectChapter={setActiveChapterId}
          onAddVolume={handleAddVolume}
          onAddChapter={handleAddChapter}
          onAutoOutline={handleAutoOutline}
          onRenameVolume={handleRenameVolume}
          onDeleteVolume={handleDeleteVolume}
          onRenameChapter={handleRenameChapter}
          onDeleteChapter={handleDeleteChapter}
          onPremiseChange={(premise) => updateProject((p) => ({ ...p, premise }))}
          onChapterNoteChange={(note) => {
            if (!activeChapterId) return
            setPrefs((pr) => ({
              ...pr,
              chapterNotes: { ...pr.chapterNotes, [activeChapterId]: note },
            }))
          }}
        />

        <div className="flex-1 flex flex-col min-w-0 bg-slate-900/50">
          <ChatComposer
            activeChapterTitle={activeChapter?.title}
            messages={activeProject?.chatHistory || []}
            promptInput={promptInput}
            aiMode={aiMode}
            busy={busy}
            enterToSend={prefs.enterToSend}
            historyOpen={false}
            onToggleHistory={() => {}}
            onPromptChange={setPromptInput}
            onModeChange={setAiMode}
            onSend={() => handleSendPrompt()}
            onSelectOption={handleSelectOption}
            onInsertToChapter={(text) => {
              if (!activeChapter) return
              handleChapterContentChange(
                activeChapter.content ? `${activeChapter.content}\n\n${text}` : text,
              )
              setStatusMsg('Đã chèn nội dung AI vào chương.')
            }}
            onClearHistory={() => updateProject((p) => ({ ...p, chatHistory: [] }))}
          />
        </div>
      </div>

      <ReviewPlanPanel
        flowPhase={flowPhase}
        pendingPlan={pendingPlan}
        busy={busy}
        gammaUnlocked={true}
        onChangePlan={setPendingPlan}
        onExecute={handleExecutePlan}
        onCancel={() => {
          setFlowPhase('idle')
          setPendingPlan(null)
        }}
      />

      <SettingsPanel
        open={settingsOpen}
        enterToSend={prefs.enterToSend}
        projectTitle={activeProject?.title}
        analyticsLog={activeProject?.analyticsLog}
        onExportAuditMd={handleExportAuditMd}
        onToggleEnterToSend={(enterToSend) => setPrefs((p) => ({ ...p, enterToSend }))}
        onExportBackup={handleExportBackup}
        onImportBackup={handleImportBackup}
        onResetAll={handleResetAll}
        onClose={() => setSettingsOpen(false)}
      />

      <ImportPreviewModal
        preview={importPreview}
        onConfirm={handleConfirmImportProject}
        onCancel={() => setImportPreview(null)}
      />
    </div>
  )
}






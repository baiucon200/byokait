import { useMemo, useState, type Dispatch, type SetStateAction } from 'react'
import type { StoryProject } from '../types'
import { loadPrefs, loadProjects, resetAllLocalData } from '../services/storage'
import { detectGenreFromText, GENRE_PRESETS } from '../services/genrePresets'
import { alphaBuildResumePoint, gammaEvaluateAutoWriteReadiness } from '../services/miniRouter'

interface UseStoryWorkspaceParams {
  setStatusMsg: Dispatch<SetStateAction<string>>
}

export function useStoryWorkspace({ setStatusMsg }: UseStoryWorkspaceParams) {
  const [projects, setProjects] = useState<StoryProject[]>(() => loadProjects())
  const [prefs, setPrefs] = useState(() => loadPrefs())
  const [activeProjectId, setActiveProjectId] = useState<string>(
    () => prefs.activeProjectId || projects[0]?.id || '',
  )
  const [activeChapterId, setActiveChapterId] = useState<string>(() => {
    const first = projects[0]?.volumes[0]?.chapters[0]
    return first?.id || ''
  })
  const [leftTab, setLeftTab] = useState<'structure' | 'notes'>('structure')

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

  const wordCount = (activeChapter?.content || '').trim()
    ? (activeChapter?.content || '').trim().split(/\s+/).length
    : 0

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

  function handleResetAll() {
    const seed = resetAllLocalData()
    setProjects(seed)
    setActiveProjectId(seed[0].id)
    setActiveChapterId(seed[0].volumes[0]?.chapters[0]?.id || '')
  }

  return {
    projects,
    setProjects,
    prefs,
    setPrefs,
    activeProjectId,
    setActiveProjectId,
    activeChapterId,
    setActiveChapterId,
    leftTab,
    setLeftTab,
    activeProject,
    gammaReadiness,
    activeChapter,
    activeVolume,
    wordCount,
    updateProject,
    syncGenreSuggestion,
    handleSyncResumePoint,
    handleToggleVolumeCollapse,
    handleResumeLastPoint,
    handleCreateProject,
    handleAddVolume,
    handleAddChapter,
    handleRenameVolume,
    handleDeleteVolume,
    handleRenameChapter,
    handleDeleteChapter,
    handleChapterContentChange,
    handleResetAll,
  }
}
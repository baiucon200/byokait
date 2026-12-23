import type { BackupPayload, GenreKey, StoryProject } from '../types'
import { GENRE_PRESETS } from './genrePresets'

const PROJECTS_KEY = 'byokait_projects_v1'
const PREFS_KEY = 'byokait_prefs_v1'

export interface UserPrefs {
  enterToSend: boolean
  activeProjectId: string | null
  chapterNotes?: Record<string, string>
}

const DEFAULT_PREFS: UserPrefs = {
  enterToSend: true,
  activeProjectId: null,
  chapterNotes: {},
}

export function normalizeProject(raw: Partial<StoryProject> | null | undefined, fallbackGenre: GenreKey = 'kich_ban_drama'): StoryProject {
  const genre: GenreKey = raw?.genre && raw.genre in GENRE_PRESETS ? raw.genre : fallbackGenre
  const preset = GENRE_PRESETS[genre]

  let volumes = Array.isArray(raw?.volumes) ? raw.volumes : []
  if (volumes.length === 0) {
    volumes = preset.sampleOutline(raw?.title || 'Tác phẩm')
  }

  // Ensure every volume has at least 1 chapter and valid id/title
  volumes = volumes.map((vol, vIdx) => {
    const volId = vol && typeof vol.id === 'string' && vol.id.trim() ? vol.id : `vol-${Date.now()}-${vIdx}`
    const volTitle = vol && typeof vol.title === 'string' ? vol.title : `Hồi ${vIdx + 1}`
    let chapters = Array.isArray(vol?.chapters) ? vol.chapters : []
    if (chapters.length === 0) {
      chapters = [{
        id: `ch-${Date.now()}-${vIdx}-0`,
        title: `${preset.chapterLabel} 1`,
        content: '',
      }]
    } else {
      chapters = chapters.map((ch, cIdx) => ({
        id: ch && typeof ch.id === 'string' && ch.id.trim() ? ch.id : `ch-${Date.now()}-${vIdx}-${cIdx}`,
        title: ch && typeof ch.title === 'string' ? ch.title : `${preset.chapterLabel} ${cIdx + 1}`,
        content: ch && typeof ch.content === 'string' ? ch.content : '',
      }))
    }
    return {
      id: volId,
      title: volTitle,
      chapters,
    }
  })

  // collapsedVolumeIds as string array
  let collapsedVolumeIds: string[] = []
  if (Array.isArray(raw?.collapsedVolumeIds)) {
    collapsedVolumeIds = raw.collapsedVolumeIds.filter((id): id is string => typeof id === 'string')
  }

  // premise as string
  const premise = typeof raw?.premise === 'string' ? raw.premise : ''

  // resumePoint safety check
  let resumePoint = raw?.resumePoint
  if (resumePoint) {
    const validVolumeIds = new Set(volumes.map((v) => v.id))
    const validChapterIds = new Set(volumes.flatMap((v) => v.chapters.map((c) => c.id)))
    const volIdOk = resumePoint.volumeId && validVolumeIds.has(resumePoint.volumeId)
    const chIdOk = resumePoint.chapterId && validChapterIds.has(resumePoint.chapterId)
    if (!volIdOk && !chIdOk) {
      resumePoint = undefined
    } else {
      resumePoint = {
        ...resumePoint,
        volumeId: volIdOk ? resumePoint.volumeId : undefined,
        chapterId: chIdOk ? resumePoint.chapterId : undefined,
        updatedAt: typeof resumePoint.updatedAt === 'string' ? resumePoint.updatedAt : new Date().toISOString(),
      }
    }
  }

  return {
    id: raw && typeof raw.id === 'string' && raw.id.trim() ? raw.id : `proj-${Date.now()}`,
    title: raw && typeof raw.title === 'string' ? raw.title : 'Tác phẩm mới',
    genre,
    premise,
    styleAnchor: typeof raw?.styleAnchor === 'string' ? raw.styleAnchor : preset.defaultStyleAnchor,
    characterAnchor: typeof raw?.characterAnchor === 'string' ? raw.characterAnchor : '',
    volumes,
    chatHistory: Array.isArray(raw?.chatHistory) ? raw.chatHistory : [],
    analyticsLog: Array.isArray(raw?.analyticsLog) ? raw.analyticsLog : [],
    resumePoint,
    collapsedVolumeIds,
    characterSuggestions: Array.isArray(raw?.characterSuggestions) ? raw.characterSuggestions : [],
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
  }
}

export function exportProjectJson(project: StoryProject): string {
  const normalized = normalizeProject(project)
  return JSON.stringify(normalized, null, 2)
}

export function createSeedProject(genre: GenreKey = 'kich_ban_drama'): StoryProject {
  const preset = GENRE_PRESETS[genre]
  const id = `proj-${Date.now()}`
  return normalizeProject({
    id,
    title: 'Biển Vô Tận',
    genre,
    premise: 'Xuyên không giữa đại dương không đáy, giành quyền sống bằng kỷ luật.',
    styleAnchor: preset.defaultStyleAnchor,
    characterAnchor: 'Nam chính 22 tuổi, áo khoác gió sẫm màu, sẹo mờ ở cằm.',
    volumes: preset.sampleOutline('Biển Vô Tận'),
    chatHistory: [],
    analyticsLog: [],
    updatedAt: new Date().toISOString(),
  })
}

export function loadProjects(): StoryProject[] {
  try {
    const raw = localStorage.getItem(PROJECTS_KEY)
    if (!raw) {
      const seed = [createSeedProject()]
      saveProjects(seed)
      return seed
    }
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed) || parsed.length === 0) {
      const seed = [createSeedProject()]
      saveProjects(seed)
      return seed
    }
    return parsed.map((p: StoryProject) => normalizeProject(p))
  } catch {
    return [createSeedProject()]
  }
}

export function importProjectJson(rawJson: string): { ok: true; project: StoryProject } | { ok: false; error: string } {
  try {
    const data = JSON.parse(rawJson) as Partial<StoryProject>
    if (!data || typeof data !== 'object') {
      return { ok: false, error: 'File JSON không hợp lệ.' }
    }
    const normalized = normalizeProject(data)

    // Assign new IDs to project, volumes, and chapters to avoid overriding existing ones
    const newProjId = `proj-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`
    const updatedVolumes = normalized.volumes.map((vol, vIdx) => {
      const newVolId = `vol-${Date.now()}-${vIdx}-${Math.random().toString(36).substring(2, 5)}`
      const newChapters = vol.chapters.map((ch, cIdx) => ({
        ...ch,
        id: `ch-${Date.now()}-${vIdx}-${cIdx}-${Math.random().toString(36).substring(2, 5)}`,
      }))
      return {
        ...vol,
        id: newVolId,
        chapters: newChapters,
      }
    })

    const oldVolIdMap = new Map(normalized.volumes.map((v, i) => [v.id, updatedVolumes[i].id]))
    const oldChIdMap = new Map()
    normalized.volumes.forEach((v, vIdx) => {
      v.chapters.forEach((c, cIdx) => {
        oldChIdMap.set(c.id, updatedVolumes[vIdx].chapters[cIdx].id)
      })
    })

    let resumePoint = normalized.resumePoint
    if (resumePoint) {
      resumePoint = {
        ...resumePoint,
        volumeId: resumePoint.volumeId ? oldVolIdMap.get(resumePoint.volumeId) : undefined,
        chapterId: resumePoint.chapterId ? oldChIdMap.get(resumePoint.chapterId) : undefined,
        updatedAt: resumePoint.updatedAt,
      }
    }

    const collapsedVolumeIds = (normalized.collapsedVolumeIds || [])
      .map((id) => oldVolIdMap.get(id))
      .filter((id): id is string => Boolean(id))

    const finalProject: StoryProject = {
      ...normalized,
      id: newProjId,
      volumes: updatedVolumes,
      resumePoint,
      collapsedVolumeIds,
      updatedAt: new Date().toISOString(),
    }

    return { ok: true, project: finalProject }
  } catch {
    return { ok: false, error: 'Không đọc được file JSON của project (sai định dạng).' }
  }
}

export function saveProjects(projects: StoryProject[]): void {
  localStorage.setItem(PROJECTS_KEY, JSON.stringify(projects))
}

export function loadPrefs(): UserPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY)
    if (!raw) return DEFAULT_PREFS
    const parsed = JSON.parse(raw) as Partial<UserPrefs>
    return {
      ...DEFAULT_PREFS,
      ...parsed,
      chapterNotes:
        parsed.chapterNotes && typeof parsed.chapterNotes === 'object'
          ? parsed.chapterNotes
          : {},
    }
  } catch {
    return DEFAULT_PREFS
  }
}

export function savePrefs(prefs: UserPrefs): void {
  localStorage.setItem(PREFS_KEY, JSON.stringify(prefs))
}

export function exportBackupJson(projects: StoryProject[], prefs: UserPrefs): string {
  const payload: BackupPayload = {
    version: 1,
    exportedAt: new Date().toISOString(),
    projects,
    preferences: {
      enterToSend: prefs.enterToSend,
      activeProjectId: prefs.activeProjectId,
    },
  }
  return JSON.stringify(payload, null, 2)
}

export function importBackupJson(
  rawJson: string,
): { ok: true; payload: BackupPayload } | { ok: false; error: string } {
  try {
    const data = JSON.parse(rawJson) as Partial<BackupPayload>
    if (!data || !Array.isArray(data.projects) || data.projects.length === 0) {
      return { ok: false, error: 'File JSON thiếu danh sách projects hợp lệ.' }
    }
    const normalized: StoryProject[] = data.projects.map((p, idx) => {
      const genre: GenreKey =
        p.genre && p.genre in GENRE_PRESETS ? p.genre : 'kich_ban_drama'
        return {
          id: p.id || `proj-${Date.now()}-${idx}`,
          title: p.title || `Tác phẩm ${idx + 1}`,
          genre,
          premise: p.premise || '',
          styleAnchor: p.styleAnchor || GENRE_PRESETS[genre].defaultStyleAnchor,
          characterAnchor: p.characterAnchor || '',
          volumes: Array.isArray(p.volumes) ? p.volumes : [],
          chatHistory: Array.isArray(p.chatHistory) ? p.chatHistory : [],
          analyticsLog: Array.isArray(p.analyticsLog) ? p.analyticsLog : [],
          collapsedVolumeIds: Array.isArray(p.collapsedVolumeIds) ? p.collapsedVolumeIds : [],
          characterSuggestions: Array.isArray(p.characterSuggestions) ? p.characterSuggestions : [],
          resumePoint: p.resumePoint,
          updatedAt: p.updatedAt || new Date().toISOString(),
        }
    })
    return {
      ok: true,
      payload: {
        version: 1,
        exportedAt: data.exportedAt || new Date().toISOString(),
        projects: normalized,
        preferences: {
          enterToSend: Boolean(data.preferences?.enterToSend ?? true),
          activeProjectId: data.preferences?.activeProjectId ?? normalized[0].id,
        },
      },
    }
  } catch {
    return { ok: false, error: 'Không đọc được file JSON (sai định dạng).' }
  }
}

export function resetAllLocalData(): StoryProject[] {
  localStorage.removeItem(PROJECTS_KEY)
  localStorage.removeItem(PREFS_KEY)
  const seed = [createSeedProject()]
  saveProjects(seed)
  return seed
}
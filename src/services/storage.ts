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

export function createSeedProject(genre: GenreKey = 'kich_ban_drama'): StoryProject {
  const preset = GENRE_PRESETS[genre]
  const id = `proj-${Date.now()}`
  return {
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
  }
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
    return parsed.map((p: StoryProject) => ({
      ...p,
      chatHistory: Array.isArray(p.chatHistory) ? p.chatHistory : [],
      analyticsLog: Array.isArray(p.analyticsLog) ? p.analyticsLog : [],
      collapsedVolumeIds: Array.isArray(p.collapsedVolumeIds) ? p.collapsedVolumeIds : [],
      characterSuggestions: Array.isArray(p.characterSuggestions) ? p.characterSuggestions : [],
      resumePoint: p.resumePoint,
    }))
  } catch {
    return [createSeedProject()]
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
export type GenreKey =
  | 'tu_tien'
  | 'hanh_dong'
  | 'tinh_cam'
  | 'truyen_ngan'
  | 'kich_ban_drama'

export interface ChapterNode {
  id: string
  title: string
  content: string
}

export interface VolumeNode {
  id: string
  title: string
  chapters: ChapterNode[]
}

export interface ChoiceAuditEntry {
  id: string
  chapterTitle: string
  genre: GenreKey
  prompt: string
  selectedOption: string
  selectedAt: string
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  options?: string[]
  selectedOption?: string
  selectedChoiceIndex?: number
  mode: 'auto' | 'mini' | 'gemini'
  receipts?: string[]
  createdAt: string
}

export interface StoryProject {
  id: string
  title: string
  genre: GenreKey
  genreLocked?: boolean
  suggestedGenre?: { key: GenreKey; reason: string }
  premise: string
  styleAnchor: string
  characterAnchor: string
  volumes: VolumeNode[]
  chatHistory?: ChatMessage[]
  analyticsLog?: ChoiceAuditEntry[]
  resumePoint?: ResumePoint
  collapsedVolumeIds?: string[]
  characterSuggestions?: CharacterSuggestion[]
  updatedAt: string
}

export interface BackupPayload {
  version: 1
  exportedAt: string
  projects: StoryProject[]
  preferences: {
    enterToSend: boolean
    activeProjectId: string | null
  }
}

export interface ComicPanel {
  panelNumber: number
  shotType: string
  sceneVi: string
  imagePromptEn: string
  dialogue: string
}
export interface ResumePoint {
  volumeId?: string
  chapterId?: string
  cursorOffset?: number
  summary?: string
  nextAction?: string
  updatedAt: string
}

export interface CharacterSuggestion {
  id: string
  name: string
  roleHint: string
  anchorSnippet: string
  mentions: number
  isAiSuggestedName?: boolean
  status: 'pending' | 'applied' | 'dismissed'
}

export interface StoryProjectExtFields {
  resumePoint?: ResumePoint
  collapsedVolumeIds?: string[]
  characterSuggestions?: CharacterSuggestion[]
}
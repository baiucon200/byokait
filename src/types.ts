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
  premise: string
  styleAnchor: string
  characterAnchor: string
  volumes: VolumeNode[]
  chatHistory?: ChatMessage[]
  analyticsLog?: ChoiceAuditEntry[]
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
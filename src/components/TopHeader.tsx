import type { StoryProject } from '../types'
import { GENRE_PRESETS } from '../services/genrePresets'

interface TopHeaderProps {
  projects: StoryProject[]
  activeProject?: StoryProject
  busy: boolean
  statusMsg: string
  onSelectProject: (projectId: string) => void
  onCreateProject: () => void
  onExportStoryboard: () => void
  onOpenSettings: () => void
}

export function TopHeader({
  projects,
  activeProject,
  busy,
  statusMsg,
  onSelectProject,
  onCreateProject,
  onExportStoryboard,
  onOpenSettings,
}: TopHeaderProps) {
  const preset = activeProject ? GENRE_PRESETS[activeProject.genre] : null

  return (
    <header className="studio-header">
      <div className="brand">
        <strong>BYOKAIT</strong>
        {activeProject && (
          <>
            <select
              value={activeProject.id}
              onChange={(e) => onSelectProject(e.target.value)}
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
            {preset && <span className="genre-badge">{preset.label}</span>}
          </>
        )}
        <button type="button" onClick={onCreateProject}>
          + Tác phẩm
        </button>
      </div>
      <div className="header-actions">
        <span className="status-pill" title={busy ? 'Đang xử lý...' : statusMsg || 'Local-first'}>
          {busy ? 'Đang xử lý...' : statusMsg || 'Local-first'}
        </span>
        <button type="button" onClick={onExportStoryboard}>
          Storyboard (.md)
        </button>
        <button type="button" onClick={onOpenSettings}>
          Cài đặt
        </button>
      </div>
    </header>
  )
}

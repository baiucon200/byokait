import { useRef } from 'react'
import type { StoryProject } from '../types'

interface TopHeaderProps {
  projects: StoryProject[]
  activeProject?: StoryProject
  busy: boolean
  statusMsg: string
  onSelectProject: (projectId: string) => void
  onCreateProject: () => void
  onImportTextFile: (file: File) => void
  onExportStoryboard: () => void
  onOpenSettings: () => void
  onCritiqueScene?: () => void
}

export function TopHeader({
  projects,
  activeProject,
  busy,
  statusMsg,
  onSelectProject,
  onCreateProject,
  onImportTextFile,
  onExportStoryboard,
  onOpenSettings,
  onCritiqueScene,
}: TopHeaderProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)

  return (
    <header className="studio-header">
      <div className="brand">
        <strong>BYOKAIT</strong>
        {activeProject && (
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
        )}
        <button type="button" onClick={onCreateProject}>
          + Tác phẩm
        </button>
      </div>
      <div className="header-actions">
        <span className="status-pill" title={busy ? 'Đang xử lý...' : statusMsg || 'Local-first'}>
          {busy ? 'Đang xử lý...' : statusMsg || 'Local-first'}
        </span>
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
        >
          Thêm file
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".txt,.md"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) onImportTextFile(f)
            e.target.value = ''
          }}
        />
        {onCritiqueScene && (
          <button type="button" onClick={onCritiqueScene}>
            Phản biện
          </button>
        )}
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
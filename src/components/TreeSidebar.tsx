import { GENRE_PRESETS } from '../services/genrePresets'
import type { GenreKey, StoryProject, VolumeNode } from '../types'

interface TreeSidebarProps {
  project: StoryProject
  activeVolume?: VolumeNode
  activeChapterId?: string
  activeChapterTitle?: string
  streamingChapterId: string | null
  leftTab: 'structure' | 'notes'
  chapterNote: string
  busy: boolean
  collapsedVolumeIds?: string[]
  onToggleVolumeCollapse?: (volumeId: string) => void
  onResumeLastPoint?: () => void
  onGenreChange: (genre: GenreKey) => void
  onSelectTab: (tab: 'structure' | 'notes') => void
  onSelectChapter: (chapterId: string) => void
  onAddVolume: () => void
  onAddChapter: (volumeId: string) => void
  onAutoOutline: () => void
  onPremiseChange: (value: string) => void
  onChapterNoteChange: (value: string) => void
}

export function TreeSidebar({
  project,
  activeVolume,
  activeChapterId,
  activeChapterTitle,
  streamingChapterId,
  leftTab,
  chapterNote,
  busy,
  collapsedVolumeIds = [],
  onToggleVolumeCollapse,
  onResumeLastPoint,
  onGenreChange,
  onSelectTab,
  onSelectChapter,
  onAddVolume,
  onAddChapter,
  onAutoOutline,
  onPremiseChange,
  onChapterNoteChange,
}: TreeSidebarProps) {
  const preset = GENRE_PRESETS[project.genre]

  return (
    <aside className="col-tree">
      <select
        value={project.genre}
        onChange={(e) => onGenreChange(e.target.value as GenreKey)}
        style={{ width: '100%' }}
      >
        {Object.values(GENRE_PRESETS).map((g) => (
          <option key={g.key} value={g.key}>{g.label}</option>
        ))}
      </select>

      <div className="left-tabs" style={{ display: 'flex', gap: '6px', margin: '8px 0' }}>
        <button
          type="button"
          className={`text-btn ${leftTab === 'structure' ? 'active' : ''}`}
          onClick={() => onSelectTab('structure')}
          style={{
            flex: 1,
            padding: '6px',
            background: leftTab === 'structure' ? 'rgba(255,255,255,0.1)' : 'transparent',
            borderRadius: '4px',
          }}
        >
          Cấu trúc
        </button>
        <button
          type="button"
          className={`text-btn ${leftTab === 'notes' ? 'active' : ''}`}
          onClick={() => onSelectTab('notes')}
          style={{
            flex: 1,
            padding: '6px',
            background: leftTab === 'notes' ? 'rgba(255,255,255,0.1)' : 'transparent',
            borderRadius: '4px',
          }}
        >
          Ghi chú
        </button>
      </div>

      {leftTab === 'structure' ? (
        <>
          {project.resumePoint?.chapterId && (
            <div
              style={{
                fontSize: '12px',
                marginBottom: '8px',
                padding: '8px',
                background: 'rgba(79, 70, 229, 0.15)',
                border: '1px solid rgba(79, 70, 229, 0.3)',
                borderRadius: '6px',
                display: 'flex',
                flexDirection: 'column',
                gap: '6px',
              }}
            >
              <div style={{ fontWeight: 600, color: 'var(--accent-color, #818cf8)' }}>
                ⭐ Tiếp tục từ hôm qua
              </div>
              <div style={{ opacity: 0.9, fontSize: '11px', lineHeight: 1.4 }}>
                {project.resumePoint.nextAction || project.resumePoint.summary || 'Quay lại chương đang viết dở'}
              </div>
              {onResumeLastPoint && (
                <button
                  type="button"
                  onClick={onResumeLastPoint}
                  style={{
                    width: '100%',
                    padding: '6px 8px',
                    background: 'var(--accent-color, #4f46e5)',
                    color: '#fff',
                    border: 'none',
                    borderRadius: '4px',
                    fontSize: '11px',
                    cursor: 'pointer',
                    fontWeight: 500,
                  }}
                >
                  Viết tiếp ngay
                </button>
              )}
            </div>
          )}

          <div
            style={{
              fontSize: '12px',
              marginBottom: '8px',
              padding: '6px',
              background: 'rgba(255,255,255,0.05)',
              borderRadius: '4px',
              wordBreak: 'break-word',
            }}
          >
            <strong>{project.title}</strong> → <strong>{activeVolume?.title || ''}</strong> →{' '}
            <strong>{activeChapterTitle || ''}</strong>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginBottom: '8px' }}>
            <button
              type="button"
              className="full-btn"
              disabled={busy}
              onClick={onAddVolume}
            >
              + Thêm {preset.volumeLabel}
            </button>
            <button
              type="button"
              className="full-btn"
              disabled={busy}
              onClick={onAutoOutline}
            >
              Khung
            </button>
          </div>

          <div className="tree-list">
            {project.volumes.map((vol) => {
              const hasActive = vol.chapters.some((c) => c.id === activeChapterId)
              const isCollapsed = collapsedVolumeIds.includes(vol.id) && !hasActive
              return (
                <div key={vol.id} className={`vol-block ${hasActive ? 'has-active' : ''}`}>
                  <div className="vol-row" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span
                        style={{ cursor: 'pointer', flex: 1, display: 'flex', alignItems: 'center', gap: '4px' }}
                        onClick={() => onToggleVolumeCollapse?.(vol.id)}
                      >
                        <span style={{ fontSize: '10px', opacity: 0.7 }}>{isCollapsed ? '▶' : '▼'}</span>
                        {vol.title}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onAddChapter(vol.id)}
                      style={{ marginTop: '4px', width: '100%' }}
                    >
                      + Thêm chương
                    </button>
                  </div>
                  {!isCollapsed && vol.chapters.map((ch) => {
                    const isStreaming = streamingChapterId === ch.id
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        className={`ch-item ${activeChapterId === ch.id ? 'active' : ''} ${isStreaming ? 'streaming' : ''}`}
                        onClick={() => onSelectChapter(ch.id)}
                      >
                        {ch.title} {isStreaming && '⏳'}
                      </button>
                    )
                  })}
                </div>
              )
            })}
          </div>
        </>
      ) : (
        <div
          className="notes-panel"
          style={{ display: 'flex', flexDirection: 'column', gap: '12px', marginTop: '8px' }}
        >
          <label className="field-label">
            Tiền đề tác phẩm (Premise)
            <textarea
              rows={4}
              value={project.premise}
              onChange={(e) => onPremiseChange(e.target.value)}
              placeholder="Nhập tiền đề, cốt truyện chung..."
              style={{
                width: '100%',
                resize: 'vertical',
                background: 'rgba(0,0,0,0.2)',
                color: 'inherit',
                border: '1px solid rgba(255,255,255,0.15)',
                borderRadius: '4px',
                padding: '8px',
              }}
            />
          </label>
          {activeChapterId && (
            <label className="field-label">
              Ghi chú chương: {activeChapterTitle}
              <textarea
                rows={6}
                value={chapterNote}
                onChange={(e) => onChapterNoteChange(e.target.value)}
                placeholder="Ghi chú riêng cho chương này..."
                style={{
                  width: '100%',
                  resize: 'vertical',
                  background: 'rgba(0,0,0,0.2)',
                  color: 'inherit',
                  border: '1px solid rgba(255,255,255,0.15)',
                  borderRadius: '4px',
                  padding: '8px',
                }}
              />
            </label>
          )}
        </div>
      )}
    </aside>
  )
}
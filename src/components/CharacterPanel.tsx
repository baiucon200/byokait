import { useState } from 'react'

interface CharacterPanelProps {
  styleAnchor: string
  characterAnchor: string
  auditCount: number
  onStyleAnchorChange: (val: string) => void
  onCharacterAnchorChange: (val: string) => void
  onOpenPersonalAi: () => void
}

export function CharacterPanel({
  styleAnchor,
  characterAnchor,
  auditCount,
  onStyleAnchorChange,
  onCharacterAnchorChange,
  onOpenPersonalAi,
}: CharacterPanelProps) {
  const [draftName, setDraftName] = useState('')
  const [draftTrait, setDraftTrait] = useState('')

  function handleAppendProfile() {
    const name = draftName.trim()
    const trait = draftTrait.trim()
    if (!name && !trait) return
    const line = name && trait ? `${name}: ${trait}` : name || trait
    const next = characterAnchor.trim()
      ? `${characterAnchor.trim()} | ${line}`
      : line
    onCharacterAnchorChange(next)
    setDraftName('')
    setDraftTrait('')
  }

  const profiles = characterAnchor
    .split('|')
    .map((s) => s.trim())
    .filter(Boolean)

  return (
    <aside className="right-panel">
      <div className="col-head">
        <strong>Hồ sơ nhân vật</strong>
        <button type="button" className="text-btn" onClick={onOpenPersonalAi}>
          Trí tuệ ({auditCount})
        </button>
      </div>

      <div className="char-quick-add">
        <input
          value={draftName}
          onChange={(e) => setDraftName(e.target.value)}
          placeholder="Tên nhân vật..."
        />
        <input
          value={draftTrait}
          onChange={(e) => setDraftTrait(e.target.value)}
          placeholder="Ngoại hình / vai trò..."
        />
        <button type="button" onClick={handleAppendProfile}>
          + Thêm hồ sơ
        </button>
      </div>

      {profiles.length > 0 && (
        <div className="char-list">
          {profiles.map((item, idx) => (
            <div key={`${idx}-${item.slice(0, 12)}`} className="char-card">
              {item}
            </div>
          ))}
        </div>
      )}

      <label className="field-label">
        Điểm neo nhân vật (tổng hợp)
        <textarea
          rows={4}
          value={characterAnchor}
          onChange={(e) => onCharacterAnchorChange(e.target.value)}
          placeholder="Mô tả ngoại hình, sẹo, trang phục giữ nhất quán..."
        />
      </label>

      <label className="field-label">
        Style Anchor (vẽ tranh / bối cảnh)
        <textarea
          rows={3}
          value={styleAnchor}
          onChange={(e) => onStyleAnchorChange(e.target.value)}
          placeholder="Phong cách khung hình, ánh sáng..."
        />
      </label>
    </aside>
  )
}
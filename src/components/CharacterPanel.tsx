import { useState } from 'react'
import type { CharacterSuggestion } from '../types'

interface CharacterPanelProps {
  styleAnchor: string
  characterAnchor: string
  auditCount: number
  characterSuggestions?: CharacterSuggestion[]
  onStyleAnchorChange: (val: string) => void
  onCharacterAnchorChange: (val: string) => void
  onOpenPersonalAi: () => void
  onUpdateSuggestionStatus?: (id: string, status: 'applied' | 'dismissed') => void
}

export function CharacterPanel({
  styleAnchor,
  characterAnchor,
  auditCount,
  characterSuggestions = [],
  onStyleAnchorChange,
  onCharacterAnchorChange,
  onOpenPersonalAi,
  onUpdateSuggestionStatus,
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

  const pendingSuggestions = characterSuggestions
    .filter((s) => {
      if (s.status !== 'pending') return false
      const clean = s.name.trim()
      // Bỏ mảnh rác < 3 ký tự hoặc chỉ gồm dấu câu/số
      return clean.length >= 3 && /[a-zA-ZÀ-ỹ]/.test(clean)
    })
    .slice(0, 3)

  function handleApplySuggestion(s: CharacterSuggestion) {
    const snippet = s.anchorSnippet || `${s.name}: ${s.roleHint}`
    const next = characterAnchor.trim()
      ? `${characterAnchor.trim()} | ${snippet}`
      : snippet
    onCharacterAnchorChange(next)
    onUpdateSuggestionStatus?.(s.id, 'applied')
  }

  return (
    <aside className="right-panel">
      <div className="col-head" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', minWidth: 0, flexWrap: 'nowrap' }}>
        <strong style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>Hồ sơ nhân vật</strong>
        <button type="button" className="text-btn char-extract-btn" onClick={onOpenPersonalAi}>
          Trích gợi ý nhân vật ({auditCount})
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

      {pendingSuggestions.length > 0 && (
        <div className="char-suggestions-box" style={{ marginBottom: '12px', padding: '8px', background: 'rgba(255,255,255,0.03)', borderRadius: '6px', border: '1px dashed var(--border-color, #333)' }}>
          <div style={{ fontSize: '12px', fontWeight: 600, marginBottom: '6px', opacity: 0.85 }}>
            Gợi ý từ bản thảo ({pendingSuggestions.length})
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {pendingSuggestions.map((s) => (
              <div key={s.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', fontSize: '12px', background: 'rgba(0,0,0,0.2)', padding: '6px 8px', borderRadius: '4px' }}>
                <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={`${s.name} (${s.mentions} lần nhắc)`}>
                  <strong>{s.name}</strong> <span style={{ opacity: 0.6 }}>({s.mentions}x)</span>
                </div>
                <div style={{ display: 'flex', gap: '4px', flexShrink: 0 }}>
                  <button
                    type="button"
                    onClick={() => handleApplySuggestion(s)}
                    style={{ fontSize: '11px', padding: '2px 6px', background: 'var(--accent-color, #4f46e5)', color: '#fff', border: 'none', borderRadius: '3px', cursor: 'pointer' }}
                  >
                    Áp dụng
                  </button>
                  <button
                    type="button"
                    onClick={() => onUpdateSuggestionStatus?.(s.id, 'dismissed')}
                    style={{ fontSize: '11px', padding: '2px 6px', background: 'transparent', color: 'inherit', border: '1px solid currentColor', borderRadius: '3px', cursor: 'pointer', opacity: 0.7 }}
                  >
                    Bỏ qua
                  </button>
                </div>
              </div>
            ))}
</div>
        </div>
      )}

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
import type { ChatMessage } from '../types'

interface ChatComposerProps {
  messages: ChatMessage[]
  promptInput: string
  aiMode: 'auto' | 'mini' | 'gemini'
  busy: boolean
  enterToSend: boolean
  historyOpen: boolean
  onToggleHistory: () => void
  onPromptChange: (val: string) => void
  onModeChange: (mode: 'auto' | 'mini' | 'gemini') => void
  onSend: () => void
  onSelectOption: (messageId: string, option: string, choiceIndex?: number) => void
  onInsertToChapter: (text: string) => void
  onClearHistory: () => void
}

export function ChatComposer({
  messages,
  promptInput,
  aiMode,
  busy,
  enterToSend,
  historyOpen,
  onToggleHistory,
  onPromptChange,
  onModeChange,
  onSend,
  onSelectOption,
  onInsertToChapter,
  onClearHistory,
}: ChatComposerProps) {
  return (
    <div
      className="chat-dock"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && historyOpen) {
          onToggleHistory()
        }
      }}
    >
      {historyOpen && (
        <div className="chat-history-drawer">
          <div className="chat-head">
            <strong>Lịch sử trò chuyện ({messages.length})</strong>
            <div className="chat-head-actions">
              {messages.length > 0 && (
                <button type="button" className="text-btn" onClick={onClearHistory}>
                  Xóa lịch sử
                </button>
              )}
              <button type="button" className="text-btn" onClick={onToggleHistory}>
                Đóng
              </button>
            </div>
          </div>
          <div className="chat-list">
            {messages.length === 0 ? (
              <div className="empty-hint">Chưa có lịch sử trò chuyện.</div>
            ) : (
              messages.map((m) => (
                <div key={m.id} className={`chat-msg ${m.role}`}>
                  <div className="chat-meta">
                    <span>{m.role === 'user' ? 'Bạn' : `AI (${m.mode})`}</span>
                    {m.role === 'assistant' && (
                      <button
                        type="button"
                        className="text-btn"
                        onClick={() => onInsertToChapter(m.content)}
                      >
                        + Chèn vào
                      </button>
                    )}
                  </div>
                  <div className="chat-body">{m.content}</div>
                  {m.receipts && m.receipts.length > 0 && (
                    <div className="chat-receipts">
                      {m.receipts.map((r, idx) => (
                        <div key={idx}>✓ {r}</div>
                      ))}
                    </div>
                  )}
                  {m.options && m.options.length > 0 && (
                    <div className={`choice-list ${m.selectedChoiceIndex !== undefined ? 'has-selection' : ''}`}>
                      {m.options.map((opt, idx) => {
                        const picked = m.selectedChoiceIndex === idx || m.selectedOption === opt
                        const isSelected = picked
                        return (
                          <button
                            key={opt}
                            type="button"
                            className={`choice-btn ${isSelected ? 'is-selected' : ''}`}
                            onClick={() => onSelectOption(m.id, opt, idx)}
                          >
                            <span>{opt}</span>
                            <span className="choice-tag">{isSelected ? 'Đã chọn' : 'Chọn'}</span>
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      <div className="pill-composer">
        <button
          type="button"
          className="pill-icon-btn"
          title="Chèn nhanh ý tưởng đang gõ vào chương"
          onClick={() => {
            if (!promptInput.trim()) return
            onInsertToChapter(promptInput.trim())
            onPromptChange('')
          }}
        >
          +
        </button>

        <textarea
          rows={1}
          className="pill-input"
          style={{ minWidth: 0, flex: 1 }}
          value={promptInput}
          onClick={() => !historyOpen && onToggleHistory()}
          onFocus={() => !historyOpen && onToggleHistory()}
          onChange={(e) => onPromptChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (enterToSend && e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              onSend()
            }
          }}
          placeholder="nhập ý tưởng..."
        />

        <select
          className="pill-mode"
          value={aiMode}
          onChange={(e) =>
            onModeChange(e.target.value as 'auto' | 'mini' | 'gemini')
          }
        >
          <option value="auto">Tự động</option>
          <option value="mini">AI mini</option>
          <option value="gemini">Gemini</option>
        </select>

        <button
          type="button"
          className="pill-send-btn"
          disabled={busy || !promptInput.trim()}
          onClick={onSend}
          title="Gửi (Enter)"
        >
          ↑
        </button>
      </div>
    </div>
  )
}
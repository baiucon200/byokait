import { useEffect, useRef } from 'react'
import type { ChatMessage } from '../types'

interface ChatComposerProps {
  messages: ChatMessage[]
  promptInput: string
  aiMode: 'auto' | 'mini' | 'gemini'
  busy: boolean
  enterToSend: boolean
  onPromptChange: (val: string) => void
  onModeChange: (mode: 'auto' | 'mini' | 'gemini') => void
  onSend: () => void
  onSelectOption: (messageId: string, option: string) => void
  onInsertToChapter: (text: string) => void
  onClearHistory: () => void
}

export function ChatComposer({
  messages,
  promptInput,
  aiMode,
  busy,
  enterToSend,
  onPromptChange,
  onModeChange,
  onSend,
  onSelectOption,
  onInsertToChapter,
  onClearHistory,
}: ChatComposerProps) {
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length])

  return (
    <div className="chat-panel">
      <div className="chat-head">
        <strong>Trao đổi ý tưởng ({messages.length})</strong>
        {messages.length > 0 && (
          <button type="button" className="text-btn" onClick={onClearHistory}>
            Xóa lịch sử
          </button>
        )}
      </div>

      <div className="chat-history">
        {messages.length === 0 ? (
          <div className="chat-empty">
            Chưa có lịch sử chat. Nhập ý tưởng bên dưới để bắt đầu.
          </div>
        ) : (
          messages.map((msg) => (
            <div key={msg.id} className={`chat-bubble ${msg.role}`}>
              <div className="chat-bubble-meta">
                <span>{msg.role === 'user' ? 'Bạn' : `AI (${msg.mode})`}</span>
                {msg.role === 'assistant' && (
                  <button
                    type="button"
                    className="text-btn"
                    onClick={() => onInsertToChapter(msg.content)}
                  >
                    + Chèn vào chương
                  </button>
                )}
              </div>

              {msg.content && <div className="chat-bubble-body">{msg.content}</div>}

              {msg.role === 'assistant' && msg.options && msg.options.length > 0 && (
                <div className="option-list">
                  {msg.options.map((opt) => {
                    const picked = msg.selectedOption === opt
                    return (
                      <button
                        key={opt}
                        type="button"
                        className={`option-chip ${picked ? 'selected' : ''}`}
                        onClick={() => onSelectOption(msg.id, opt)}
                      >
                        <span>{picked ? `✓ ${opt}` : opt}</span>
                        <span className="option-tag">{picked ? 'Đã chọn' : 'Chọn'}</span>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>
          ))
        )}
        <div ref={endRef} />
      </div>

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
          value={promptInput}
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
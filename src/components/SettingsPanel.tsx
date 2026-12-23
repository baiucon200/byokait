import { useMemo, useRef, useState } from 'react'
import { getGeminiApiKey, setGeminiApiKey } from '../services/geminiClient'
import { buildPersonalAiSummary } from '../services/genrePresets'
import type { ChoiceAuditEntry } from '../types'

interface SettingsPanelProps {
  open: boolean
  enterToSend: boolean
  projectTitle?: string
  analyticsLog?: ChoiceAuditEntry[]
  onExportAuditMd?: () => void
  onToggleEnterToSend: (val: boolean) => void
  onExportBackup: () => void
  onImportBackup: (rawJson: string) => { ok: boolean; error?: string }
  onResetAll: () => void
  onClose: () => void
}

export function SettingsPanel({
  open,
  enterToSend,
  projectTitle = 'Tác phẩm',
  analyticsLog = [],
  onExportAuditMd,
  onToggleEnterToSend,
  onExportBackup,
  onImportBackup,
  onResetAll,
  onClose,
}: SettingsPanelProps) {
  const [apiKey, setApiKey] = useState(() => getGeminiApiKey())
  const [status, setStatus] = useState('')
  const fileInputRef = useRef<HTMLInputElement>(null)

  const summary = useMemo(
    () => buildPersonalAiSummary(analyticsLog),
    [analyticsLog],
  )

  if (!open) return null

  const hasKey = Boolean(getGeminiApiKey())

  function handleSaveKey() {
    setGeminiApiKey(apiKey)
    setStatus(apiKey.trim() ? 'Đã lưu Gemini API key (BYOK).' : 'Đã xóa key, về AI mini.')
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      const res = onImportBackup(String(reader.result || ''))
      setStatus(res.ok ? 'Đã khôi phục bản sao lưu JSON.' : res.error || 'Lỗi nhập file.')
    }
    reader.onerror = () => {
      setStatus('Lỗi đọc file.')
    }
    reader.readAsText(file)
    e.target.value = ''
  }

  function handleReset() {
    if (!window.confirm('Xóa toàn bộ dữ liệu cục bộ và tạo lại dự án mẫu?')) return
    onResetAll()
    setStatus('Đã xóa dữ liệu test.')
  }

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <strong>Cài đặt BYOKAIT</strong>
          <button type="button" onClick={onClose}>Đóng</button>
        </div>

        <div className="settings-group">
          <div className="group-title">AI & Kết nối</div>
          <div className="muted">
            Chế độ hiện tại: <strong>{hasKey ? 'Gemini API (BYOK)' : 'AI mini (local)'}</strong>
          </div>
          <div className="row">
            <input
              type="password"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              placeholder="Dán Gemini API key..."
            />
            <button type="button" onClick={handleSaveKey}>Lưu</button>
            <button
              type="button"
              onClick={() => {
                setApiKey('')
                setGeminiApiKey('')
                setStatus('Đã xóa key.')
              }}
            >
              Xóa
            </button>
          </div>
          <a
            href="https://aistudio.google.com/apikey"
            target="_blank"
            rel="noreferrer"
          >
            Lấy API key miễn phí (mở tab mới)
          </a>
        </div>

        <hr />

        <div className="settings-group">
          <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
            <div className="group-title">Trí tuệ cá nhân · {projectTitle}</div>
            {onExportAuditMd && (
              <button type="button" onClick={onExportAuditMd}>Xuất .md</button>
            )}
          </div>
          <div className="muted">
            Tổng chốt: <strong>{summary.total}</strong> · A: {summary.counts.A} · B: {summary.counts.B} · C: {summary.counts.C} · Khác: {summary.counts.Khac}
          </div>
          <div className="muted">{summary.tasteNote}</div>
          {summary.recent.length > 0 && (
            <div className="audit-box">
              {summary.recent.map((entry) => (
                <div key={entry.id} className="audit-item">
                  <div className="audit-meta">{entry.chapterTitle}</div>
                  <div>✓ {entry.selectedOption}</div>
                </div>
              ))}
            </div>
          )}
        </div>

        <hr />

        <div className="settings-group">
          <div className="group-title">Soạn thảo</div>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={enterToSend}
              onChange={(e) => onToggleEnterToSend(e.target.checked)}
            />
            Enter để gửi ý tưởng AI
          </label>
        </div>

        <hr />

        <div className="settings-group">
          <div className="group-title">Dữ liệu của bạn</div>
          <div className="row">
            <button type="button" onClick={onExportBackup}>Xuất sao lưu (.json)</button>
            <button type="button" onClick={() => fileInputRef.current?.click()}>
              Nhập sao lưu (.json)
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={handleFileChange}
            />
          </div>
          <button type="button" className="danger-btn" onClick={handleReset}>
            Xóa dữ liệu test
          </button>
        </div>

        {status && <div className="status-line">{status}</div>}
      </div>
    </div>
  )
}
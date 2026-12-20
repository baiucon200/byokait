import type { ImportPreview } from '../services/fileImporter'

interface ImportPreviewModalProps {
  preview: ImportPreview | null
  onConfirm: () => void
  onCancel: () => void
}

export function ImportPreviewModal({
  preview,
  onConfirm,
  onCancel,
}: ImportPreviewModalProps) {
  if (!preview) return null

  return (
    <div className="modal-backdrop">
      <div className="modal-card">
        <h3>Xác nhận nhập tác phẩm từ file</h3>
        <p><strong>Tên file:</strong> {preview.fileName}</p>
        <p><strong>Tên tác phẩm gợi ý:</strong> {preview.suggestedTitle}</p>
        <p>
          <strong>Tổng số:</strong> {preview.volumes.length} Tập / {preview.totalChapters} Chương
        </p>
        {preview.warning && (
          <p className="warning-text" style={{ color: '#e67e22', fontWeight: 500 }}>
            ⚠️ {preview.warning}
          </p>
        )}
        <div
          className="preview-volumes-summary"
          style={{
            maxHeight: '180px',
            overflowY: 'auto',
            margin: '12px 0',
            padding: '8px',
            background: 'rgba(255,255,255,0.03)',
            borderRadius: '6px',
          }}
        >
          {preview.volumes.map((vol, vIdx) => (
            <div key={vIdx} style={{ fontSize: '13px', marginBottom: '6px' }}>
              <strong>{vol.title}</strong> ({vol.chapters.length} chương)
            </div>
          ))}
        </div>
        <div
          className="modal-actions"
          style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', marginTop: '16px' }}
        >
          <button type="button" onClick={onCancel}>Hủy</button>
          <button type="button" className="primary-btn" onClick={onConfirm}>
            Tạo tác phẩm mới
          </button>
        </div>
      </div>
    </div>
  )
}
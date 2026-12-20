export interface PendingPlan {
  title: string
  volumeTitle: string
  chapterTitles: string[]
}

interface ReviewPlanPanelProps {
  flowPhase: 'idle' | 'review' | 'executing'
  pendingPlan: PendingPlan | null
  busy: boolean
  onChangePlan: (next: PendingPlan) => void
  onExecute: () => void
  onCancel: () => void
}

export function ReviewPlanPanel({
  flowPhase,
  pendingPlan,
  busy,
  onChangePlan,
  onExecute,
  onCancel,
}: ReviewPlanPanelProps) {
  if (flowPhase === 'review' && pendingPlan) {
    return (
      <div
        style={{
          background: 'rgba(30, 41, 59, 0.95)',
          border: '1px solid #3b82f6',
          borderRadius: '8px',
          padding: '12px',
          marginBottom: '12px',
        }}
      >
        <h4 style={{ margin: '0 0 8px 0', color: '#60a5fa' }}>
          Duyệt kế hoạch cấu trúc tự động
        </h4>
        <label style={{ display: 'block', fontSize: '12px', marginBottom: '6px' }}>
          Tên Tập / Hồi:
          <input
            type="text"
            value={pendingPlan.volumeTitle}
            onChange={(e) =>
              onChangePlan({ ...pendingPlan, volumeTitle: e.target.value })
            }
            style={{
              width: '100%',
              marginTop: '2px',
              background: 'rgba(0,0,0,0.3)',
              color: '#fff',
              border: '1px solid #475569',
              borderRadius: '4px',
              padding: '6px',
            }}
          />
        </label>
        <div style={{ fontSize: '12px', marginBottom: '6px' }}>Danh sách Chương / Cảnh:</div>
        {pendingPlan.chapterTitles.map((chTitle, idx) => (
          <input
            key={idx}
            type="text"
            value={chTitle}
            onChange={(e) => {
              const updated = [...pendingPlan.chapterTitles]
              updated[idx] = e.target.value
              onChangePlan({ ...pendingPlan, chapterTitles: updated })
            }}
            style={{
              width: '100%',
              marginBottom: '4px',
              background: 'rgba(0,0,0,0.3)',
              color: '#fff',
              border: '1px solid #475569',
              borderRadius: '4px',
              padding: '4px 6px',
              fontSize: '12px',
            }}
          />
        ))}
        <div style={{ display: 'flex', gap: '8px', marginTop: '10px', justifyContent: 'flex-end' }}>
          <button type="button" disabled={busy} onClick={onCancel}>
            Hủy
          </button>
          <button
            type="button"
            className="primary-btn"
            disabled={busy || pendingPlan.chapterTitles.length === 0}
            onClick={onExecute}
          >
            Chạy thực thi
          </button>
        </div>
      </div>
    )
  }

  if (flowPhase === 'executing') {
    return (
      <div
        style={{
          background: 'rgba(15, 23, 42, 0.95)',
          border: '1px solid #10b981',
          borderRadius: '8px',
          padding: '12px',
          marginBottom: '12px',
          textAlign: 'center',
        }}
      >
        <div style={{ color: '#34d399', fontWeight: 600 }}>
          Đang thực thi cấu trúc và sinh nội dung tự động...
        </div>
        <div className="muted" style={{ fontSize: '12px', marginTop: '4px' }}>
          Hệ thống đang gọi AI để viết các chương theo kế hoạch.
        </div>
      </div>
    )
  }

  return null
}
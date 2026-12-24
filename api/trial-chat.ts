import type { VercelRequest, VercelResponse } from '@vercel/node'

const GEMINI_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent'

const MAX_TRIAL_USES = 5

// In-memory fallback tracking map for local dev / serverless instances
const memoryIpUsage = new Map<string, number>()

function parseCookies(cookieHeader?: string): Record<string, string> {
  const list: Record<string, string> = {}
  if (!cookieHeader) return list
  cookieHeader.split(';').forEach((cookie) => {
    const parts = cookie.split('=')
    if (parts.length === 2) {
      list[parts[0].trim()] = decodeURIComponent(parts[1].trim())
    }
  })
  return list
}

export default async function handler(req: VercelRequest, res: VercelResponse) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', ['POST'])
    return res.status(405).json({ error: `Method ${req.method} Not Allowed` })
  }

  const apiKey = process.env.GEMINI_API_KEY
  if (!apiKey || !apiKey.trim()) {
    return res.status(503).json({ error: 'Trial API chưa được cấu hình' })
  }

  const { question, genre = 'kich_ban_drama', chapterTitle = 'Chương 1', chapterTail = '' } = req.body || {}

  if (typeof question !== 'string' || !question.trim()) {
    return res.status(400).json({ error: 'Thiếu nội dung câu hỏi (question).' })
  }

  if (question.length > 500) {
    return res.status(400).json({ error: 'Câu hỏi vượt quá giới hạn 500 ký tự.' })
  }

  if (typeof chapterTail === 'string' && chapterTail.length > 1000) {
    return res.status(400).json({ error: 'Nội dung ngữ cảnh chương vượt quá giới hạn 1000 ký tự.' })
  }

  // Cookie and IP usage tracking
  const cookies = parseCookies(req.headers.cookie)
  const clientIp = (
    (req.headers['x-forwarded-for'] as string) ||
    req.socket.remoteAddress ||
    '127.0.0.1'
  ).split(',')[0].trim()

  let currentUsed = 0
  const cookieVal = cookies['byokait_trial_used']
  if (cookieVal) {
    const parsed = parseInt(cookieVal, 10)
    if (!isNaN(parsed)) currentUsed = parsed
  }

  const memoryVal = memoryIpUsage.get(clientIp) || 0
  currentUsed = Math.max(currentUsed, memoryVal)

  if (currentUsed >= MAX_TRIAL_USES) {
    res.setHeader(
      'Set-Cookie',
      `byokait_trial_used=${currentUsed}; HttpOnly; Path=/; SameSite=Lax; Max-Age=2592000`,
    )
    return res.status(429).json({
      error: `Bạn đã dùng hết ${MAX_TRIAL_USES} lượt dùng thử miễn phí.`,
      remaining: 0,
    })
  }

  const nextUsed = currentUsed + 1
  const remaining = Math.max(0, MAX_TRIAL_USES - nextUsed)

  // Construct Gemini prompt for trial chat
  const prompt = [
    `[Dùng thử Gemini 2.5 Flash - BYOKAIT Trial]`,
    `- Thể loại: ${genre}`,
    `- Tiêu đề cảnh/chương: ${chapterTitle}`,
    `- Nội dung đoạn cuối:\n${chapterTail || '(Chưa có nội dung)'}`,
    `- Yêu cầu của người dùng: ${question.trim()}`,
    ``,
    `Hãy trả về kết quả dưới dạng JSON object hợp lệ (không kèm markdown thừa) theo cấu trúc sau:`,
    `{`,
    `  "summary": "Tóm tắt hướng đi / phản hồi ngắn gọn, cô đọng bằng tiếng Việt (tối đa 4 câu)",`,
    `  "options": ["Lựa chọn A phát triển cốt truyện", "Lựa chọn B phản biện/đẩy cao trào", "Lựa chọn C hướng đi bất ngờ"]`,
    `}`,
    `Đảm bảo có đúng 3 lựa chọn A/B/C trong mảng options.`
  ].join('\n')

  try {
    const geminiRes = await fetch(`${GEMINI_ENDPOINT}?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
      }),
    })

    if (!geminiRes.ok) {
      return res.status(502).json({ error: `Lỗi kết nối Gemini API (HTTP ${geminiRes.status}).` })
    }

    const data = await geminiRes.json()
    const rawText = String(data?.candidates?.[0]?.content?.parts?.[0]?.text ?? '').trim()

    let parsedResult: { summary?: string; options?: string[] } = {}
    try {
      const cleaned = rawText
        .replace(/```json\s*/gi, '')
        .replace(/```\s*/g, '')
        .trim()
      const start = cleaned.indexOf('{')
      const end = cleaned.lastIndexOf('}')
      if (start !== -1 && end !== -1) {
        parsedResult = JSON.parse(cleaned.slice(start, end + 1))
      } else {
        parsedResult = JSON.parse(cleaned)
      }
    } catch {
      // Fallback parser if JSON parsing fails
      parsedResult = {
        summary: rawText || 'Gợi ý từ Gemini trial.',
        options: [
          'Tiếp tục triển khai theo hướng xung đột trực diện',
          'Tạo nút thắt tâm lý hoặc tình huống bất ngờ',
          'Rút gọn nhịp độ, chuyển sang phân cảnh kế tiếp',
        ],
      }
    }

    const summary = String(parsedResult.summary || rawText || 'Gợi ý từ Gemini trial.')
    const options = Array.isArray(parsedResult.options)
      ? parsedResult.options.map(String).slice(0, 3)
      : [
          'Tiếp tục triển khai theo hướng xung đột trực diện',
          'Tạo nút thắt tâm lý hoặc tình huống bất ngờ',
          'Rút gọn nhịp độ, chuyển sang phân cảnh kế tiếp',
        ]

    // Update tracking
    memoryIpUsage.set(clientIp, nextUsed)
    res.setHeader(
      'Set-Cookie',
      `byokait_trial_used=${nextUsed}; HttpOnly; Path=/; SameSite=Lax; Max-Age=2592000`,
    )

    return res.status(200).json({
      summary,
      options,
      remaining,
    })
  } catch (err) {
    return res.status(500).json({
      error: err instanceof Error ? err.message : 'Lỗi hệ thống khi gọi trial chat.',
    })
  }
}

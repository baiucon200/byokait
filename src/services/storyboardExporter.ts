import type { ComicPanel, StoryProject } from '../types'

export function buildPanelsFromChapter(
  project: StoryProject,
  chapterTitle: string,
  content: string,
): ComicPanel[] {
  const lines = content
    .split(/\n+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 6)

  const shots = ['Toàn cảnh', 'Trung cảnh', 'Cận cảnh', 'Góc từ dưới', 'Vai qua vai', 'Đặc tả']
  const anchorSuffix = `${project.styleAnchor}, ${project.characterAnchor}`.trim()

  if (lines.length === 0) {
    return [
      {
        panelNumber: 1,
        shotType: 'Toàn cảnh',
        sceneVi: `Mở cảnh cho ${chapterTitle}`,
        imagePromptEn: `Establishing shot of ${project.title}, ${anchorSuffix}`,
        dialogue: '',
      },
    ]
  }

  return lines.map((line, i) => {
    const quoteMatch = line.match(/[“"](.+?)[”"]/)
    const dialogue = quoteMatch ? quoteMatch[1] : ''
    return {
      panelNumber: i + 1,
      shotType: shots[i % shots.length],
      sceneVi: line,
      imagePromptEn: `${shots[i % shots.length]} comic panel, ${line.slice(0, 120)}, ${anchorSuffix}`,
      dialogue,
    }
  })
}

export function formatStoryboardMarkdown(
  project: StoryProject,
  chapterTitle: string,
  panels: ComicPanel[],
): string {
  const header = [
    `# Storyboard: ${project.title} — ${chapterTitle}`,
    `- Style Anchor: ${project.styleAnchor}`,
    `- Character Anchor: ${project.characterAnchor}`,
    '',
  ].join('\n')

  const body = panels
    .map((p) =>
      [
        `## Khung ${p.panelNumber} (${p.shotType})`,
        `- Mô tả: ${p.sceneVi}`,
        `- Prompt (EN): \`${p.imagePromptEn}\``,
        `- Thoại: ${p.dialogue || '(không có)'}`,
        '',
      ].join('\n'),
    )
    .join('\n')

  return header + body
}
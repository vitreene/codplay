import type { ElceResolvedPlayerSettings } from '../../../../../domain/editor-settings/editor-settings-types'
import type { LearningReadingOrganization } from '../../../reading/learning-reading-organization'
import { createRichTextDocumentFromPlainText, plainTextFromValue } from '../../../inline-text/learning-inline-text-value'
import { inlineSegments } from '../../../inline-text/learning-inline-text-scene'
import type { InlineSegment } from '../../../inline-text/learning-inline-text-scene'
import { buildSummaryEntries, createSummaryTree } from '../learning-summary-scene-builder'
import type { SummaryTreeEntry } from '../learning-summary-scene-builder'
import type { SummaryMenuEntry, SummaryMenuInlineSegment, SummaryMenuModel } from './summary-menu-model'

/** Projects the existing Learning summary tree into serializable plugin options. */
export function buildSummaryMenuModel(
  document: LearningReadingOrganization,
  motion: ElceResolvedPlayerSettings['navigation']['summaryDrawerMotion'],
): SummaryMenuModel {
  const foldChapters = document.data.summary.displayMode === 'chapters'
  const entries = buildSummaryEntries(document, { kind: 'root' }, { includeChapterContents: foldChapters })
  const tree = createSummaryTree(document, entries, { kind: 'root' })
  return {
    documentId: document.id,
    title: summaryTextSegments(document.data.summary.title),
    description: summaryTextSegments(document.data.summary.description),
    showSummaryLink: document.data.summary.showAtRoot,
    entries: tree.map(projectEntry),
    motion,
    foldChapters,
  }
}

/** Projects each existing tree entry without changing its order or route. */
function projectEntry(entry: SummaryTreeEntry): SummaryMenuEntry {
  if (entry.kind === 'page') {
    return {
      kind: 'page',
      id: entry.entry.id,
      pageId: entry.entry.pageId,
      label: plainTextFromValue(entry.entry.title),
      parentChapterId: entry.entry.parentChapterId,
    }
  }
  return {
    kind: 'chapter',
    id: entry.id,
    label: plainTextFromValue(entry.title),
    heading: summaryTextSegments(entry.title),
    ...(entry.entry === undefined ? {} : {
      target: {
        pageId: entry.entry.pageId,
        label: plainTextFromValue(entry.entry.title),
      },
    }),
    children: entry.children.map(projectEntry),
  }
}

/** Converts projected author text into the existing safe inline segment circuit. */
function summaryTextSegments(value: LearningReadingOrganization['data']['summary']['title']): readonly SummaryMenuInlineSegment[] {
  const document = typeof value === 'string' ? createRichTextDocumentFromPlainText(value) : value
  return inlineSegments(document.content)
    .filter((segment): segment is Extract<InlineSegment, { kind: 'text' | 'link' }> => segment.kind === 'text' || segment.kind === 'link')
    .map((segment) => segment.kind === 'text'
      ? { kind: 'text', html: segment.html }
      : {
        kind: 'link',
        pageId: segment.pageId,
        label: segment.label,
        presentation: segment.presentation,
        marks: segment.marks,
      })
}

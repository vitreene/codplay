import { describe, expect, it } from 'vitest'
import type { SightyViewGraph } from '@codplay/sighty'
import { ViewGraphDiff } from './view-graph-diff'

type Graph = SightyViewGraph<string, string>

/** Builds a root view holding one chapter entry whose content slot lists the given pages in order. */
function graphOf(pageIds: readonly string[], options: Readonly<{ start?: string; chapterAction?: `action:${string}:${string}` }> = {}): Graph {
  return {
    start: 'root',
    views: {
      root: {
        view: {
          scene: 'layout',
          views: {
            start: 'chapter',
            views: {
              chapter: {
                ...(options.chapterAction === undefined ? {} : { action: options.chapterAction }),
                view: {
                  slots: {
                    content: {
                      start: options.start ?? pageIds[0] ?? 'empty',
                      views: Object.fromEntries(pageIds.map((pageId, index) => [pageId, {
                        view: { scene: `scene-${pageId}` },
                        actions: { next: { go: { path: `root/chapter/content/${pageIds[index + 1] ?? 'none'}` } } },
                      }])),
                    },
                  },
                },
              },
            },
          },
        },
      },
    },
  }
}

describe('ViewGraphDiff', () => {
  it('has no mutation between equal graphs', () => {
    expect(ViewGraphDiff.between(graphOf(['a', 'b']), graphOf(['a', 'b']))).toEqual([])
  })

  it('adds the new page view and updates only the neighbor whose route changed', () => {
    const mutations = ViewGraphDiff.between(graphOf(['a', 'b']), graphOf(['a', 'b', 'c']))!

    expect(mutations).toEqual([
      expect.objectContaining({ kind: 'add-view', parent: { path: 'root/chapter' }, slot: 'content', id: 'c' }),
      { kind: 'update-view', target: { path: 'root/chapter/content/b' }, patch: { actions: { next: { go: { path: 'root/chapter/content/c' } } } } },
    ])
  })

  it('removes a page view and updates the route of its predecessor', () => {
    const mutations = ViewGraphDiff.between(graphOf(['a', 'b', 'c']), graphOf(['a', 'c']))!

    expect(mutations).toEqual([
      { kind: 'remove-view', target: { path: 'root/chapter/content/b' } },
      { kind: 'update-view', target: { path: 'root/chapter/content/a' }, patch: { actions: { next: { go: { path: 'root/chapter/content/c' } } } } },
    ])
  })

  it('refuses a change of graph scope such as the start view', () => {
    expect(ViewGraphDiff.between(graphOf(['a', 'b']), graphOf(['b', 'a']))).toBeUndefined()
  })

  it('refuses a view whose own field was removed, and a changed scene', () => {
    expect(ViewGraphDiff.between(graphOf(['a'], { chapterAction: 'action:test:x' }), graphOf(['a']))).toBeUndefined()
    const changedScene = graphOf(['a'])
    ;((changedScene as { views: Record<string, { view: { scene: string } }> }).views.root!.view).scene = 'other'
    expect(ViewGraphDiff.between(graphOf(['a']), changedScene)).toBeUndefined()
  })
})

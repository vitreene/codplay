// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest'

import { createZoneEditorV2 } from '../src/zone-editor-v2'
import type { ZoneEditorV2Pose } from '../src/zone-editor-v2'

/** Scene root of 400 × 200 px laid out at the viewport origin. */
function sceneRoot(): HTMLElement {
  const root = document.createElement('section')
  Object.defineProperties(root, {
    clientWidth: { configurable: true, value: 400 },
    clientHeight: { configurable: true, value: 200 },
    getBoundingClientRect: {
      configurable: true,
      value: () => ({ x: 0, y: 0, left: 0, top: 0, right: 400, bottom: 200, width: 400, height: 200, toJSON: () => ({}) }),
    },
  })
  document.body.append(root)
  return root
}

afterEach(() => {
  document.body.replaceChildren()
})

describe('zone editor V2 — cell under a point', () => {
  it('returns the cell of a gutter grid on a translated surface, and null outside it', () => {
    // A 1 × 3 surface of 300 × 100 px at (50, 50), with 30 px gutters: cells of 80 px.
    const pose: ZoneEditorV2Pose = { origin: { x: 50, y: 50 }, matrix: { a: 1, b: 0, c: 0, d: 1 }, localWidth: 300, localHeight: 100 }
    const editor = createZoneEditorV2({
      sceneRoot: sceneRoot(),
      getPose: () => pose,
      initialState: { grid: { rows: 1, cols: 3, gap: { row: 0, col: 30 } }, zones: [{ id: 'z', name: 'z', row: 1, col: 3, rowSpan: 1, colSpan: 1 }] },
      onZonesChange: () => {},
      onSelectionChange: () => {},
    })

    expect(editor.getCellAtPoint(60, 100)).toEqual({ row: 1, col: 1 })
    expect(editor.getCellAtPoint(200, 100)).toEqual({ row: 1, col: 2 })
    expect(editor.getCellAtPoint(340, 100)).toEqual({ row: 1, col: 3 })
    expect(editor.getZoneIdsAtPoint(340, 100)).toEqual(['z'])
    expect(editor.getCellAtPoint(20, 100)).toBeNull()
    expect(editor.getZoneIdsAtPoint(20, 100)).toEqual([])
    editor.destroy()
  })
})

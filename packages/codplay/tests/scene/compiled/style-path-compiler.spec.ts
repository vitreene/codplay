import { describe, expect, it } from 'vitest'

import { isPreparedPath } from '../../../src/ace'
import { compileStylePaths } from '../../../src/scene/compiled'

const ARC = 'M 0 0 A 0.5 0.5 0 0 1 1 0'

describe('x/y animation path compilation', () => {
  it('prepares the path of each axis declaration and keeps its other fields', () => {
    const compiled = compileStylePaths({
      style: {
        x: { from: 10, to: 50, duration: 2000, ease: 'inOut', path: ARC, orientToPath: true, rotateOffset: { from: 0, to: 90 } },
        y: { from: 10, to: 20, duration: 1500, path: 'M 0 0 L 0.5 0.5 L 1 0' },
        opacity: { from: 0, to: 1 },
      },
    }, 'action') as { style: Record<string, Record<string, unknown>> }

    expect(isPreparedPath(compiled.style.x!.path)).toBe(true)
    expect(isPreparedPath(compiled.style.y!.path)).toBe(true)
    expect(compiled.style.x).toMatchObject({ from: 10, to: 50, duration: 2000, ease: 'inOut', orientToPath: true, rotateOffset: { from: 0, to: 90 } })
    expect(compiled.style.opacity).toEqual({ from: 0, to: 1 })
  })

  it('compiles the path of a sequence step action', () => {
    const compiled = compileStylePaths([{ durationMs: 100, action: { style: { y: { to: 5, path: ARC } } } }], 'sequence')
    expect(isPreparedPath((compiled as [{ action: { style: { y: { path: unknown } } } }])[0].action.style.y.path)).toBe(true)
  })

  it('leaves an action without path fields unchanged', () => {
    const action = { style: { x: { from: 0, to: 10, duration: 100 } } }
    expect(compileStylePaths(action, 'plain')).toBe(action)
  })

  it('applies the move.transition checks to the path fields', () => {
    expect(() => compileStylePaths({ style: { x: { to: 1, orientToPath: true } } }, 'orient'))
      .toThrow('orient.style.x.orientToPath requires a path.')
    expect(() => compileStylePaths({ style: { x: { to: 1, path: ARC, orientToPath: 'yes' } } }, 'orient'))
      .toThrow('orient.style.x.orientToPath must be a boolean.')
    expect(() => compileStylePaths({ style: { y: { to: 1, path: ARC, rotateOffset: { from: 0 } } } }, 'offset'))
      .toThrow('offset.style.y.rotateOffset must be { from: number, to: number }.')
    expect(() => compileStylePaths({ style: { x: { to: 1, path: 42 } } }, 'kind'))
      .toThrow('kind.style.x.path must be an SVG path d string.')
    expect(() => compileStylePaths({ style: { x: { to: 1, path: 'M 0 0 C 0 1 1 1 1 0' } } }, 'cubic'))
      .toThrow('cubic.style.x.path:')
  })

  it('refuses an action that carries both a move and a path on x or y', () => {
    expect(() => compileStylePaths({
      move: { target: 'b', transition: { duration: 300 } },
      style: { x: { to: 10, path: ARC } },
    }, 'both')).toThrow('both: an action cannot carry both move and a path on style.x')
  })
})

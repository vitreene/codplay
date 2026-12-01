import { describe, expect, it } from 'vitest'

import { prepareSvgPath } from '../../../src/ace'
import { parseDataMove, parseMove, parseMoveTransition } from '../../../src/scene/compiled'

const PATH = prepareSvgPath('M 0 0 A 0.5 0.5 0 0 1 1 0', { precision: 2 })

describe('move signature', () => {
  it('tags a position move, its string form and its fields', () => {
    expect(parseMove('@root')).toEqual({ ok: true, move: { kind: 'position', target: '@root' } })
    expect(parseMove({ target: 'list', mode: 'first', reparent: true, reorder: false, resize: { height: 'preserve' }, transition: { duration: 300, delay: 50, ease: 'inOut', path: PATH, orientToPath: true, rotateOffset: { from: 0, to: 90 } } }))
      .toEqual({ ok: true, move: { kind: 'position', target: 'list', mode: 'first', reparent: true, reorder: false, resize: { height: 'preserve' }, transition: { duration: 300, delay: 50, ease: 'inOut', path: PATH, orientToPath: true, rotateOffset: { from: 0, to: 90 } } } })
    expect(parseMove({ target: 'list', mode: 2 })).toMatchObject({ ok: true, move: { kind: 'position', mode: 2 } })
  })

  it('tags a geometry move', () => {
    expect(parseMove({ from: { x: 1 }, to: { x: 5, w: 10 }, transition: { duration: 200 } }))
      .toEqual({ ok: true, move: { kind: 'geometry', from: { x: 1 }, to: { x: 5, w: 10 }, transition: { duration: 200 } } })
  })

  it('reads an already tagged move with the same table', () => {
    expect(parseMove({ kind: 'position', target: 'list' })).toEqual({ ok: true, move: { kind: 'position', target: 'list' } })
    expect(parseMove({ kind: 'geometry', target: 'list' })).toEqual({ ok: false, message: 'move.kind geometry does not match its fields (position).' })
  })

  it('refuses a declaration that belongs to no variant, or to both', () => {
    expect(parseMove({ transition: { duration: 100 } })).toEqual({ ok: false, message: 'move must declare target or to.' })
    expect(parseMove({ target: 'list', to: { x: 1 } })).toEqual({ ok: false, message: 'move cannot declare both target and to.' })
    expect(parseMove(42)).toEqual({ ok: false, message: 'move must be a target string or an object.' })
  })

  it('refuses unknown fields and invalid values, naming their path', () => {
    expect(parseMove({ target: 'list', from: { x: 1 } })).toEqual({ ok: false, message: 'move.from is not a field of a position move.' })
    expect(parseMove({ to: { x: 1 }, reparent: true })).toEqual({ ok: false, message: 'move.reparent is not a field of a geometry move.' })
    expect(parseMove({ target: 42 })).toEqual({ ok: false, message: 'move.target must be a string.' })
    expect(parseMove({ target: 'list', mode: 'middle' })).toEqual({ ok: false, message: 'move.mode must be auto, first, last, append, prepend or a finite number.' })
    expect(parseMove({ target: 'list', resize: { height: 'invalid' } })).toEqual({ ok: false, message: 'move.resize.height must be auto, preserve or container.' })
    expect(parseMove({ to: { width: 1 } })).toEqual({ ok: false, message: 'move.to.width is not a field of a geometry { x?, y?, w?, h? }.' })
    expect(parseMove({ target: 'list', transition: { duration: 0 } })).toEqual({ ok: false, message: 'move.transition.duration must be a positive finite number.' })
    expect(parseMove({ target: 'list', transition: { path: 'M 0 0 L 1 0' } })).toEqual({ ok: false, message: 'move.transition.path must be a prepared path.' })
    expect(parseMove({ target: 'list', transition: { orientToPath: true } })).toEqual({ ok: false, message: 'move.transition.orientToPath requires a path.' })
    expect(parseMove({ target: 'list', transition: { traversal: 'arc-length' } })).toEqual({ ok: false, message: 'move.transition.traversal is not a field of a move transition.' })
  })

  it('analyzes the move of a payload and a transition fragment alone', () => {
    expect(parseDataMove({ content: 'x', move: { target: 'list' } })).toEqual({ ok: true, data: { content: 'x', move: { kind: 'position', target: 'list' } } })
    expect(parseDataMove({ content: 'x' })).toEqual({ ok: true, data: { content: 'x' } })
    expect(parseDataMove({ move: { target: 7 } })).toEqual({ ok: false, message: 'data.move.target must be a string.' })
    expect(parseMoveTransition({ duration: 420 })).toEqual({ duration: 420 })
    expect(parseMoveTransition({ duration: -1 })).toBeUndefined()
  })
})

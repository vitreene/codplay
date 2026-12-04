import { describe, expect, it } from 'vitest'

import { CodPlay, type CodPlayFrameScheduler, type SceneDoc } from '../../../src'
import { materializeScene, resolveScene } from '../../../src/runtime/player'
import type { CompiledScene } from '../../../src/scene/compiled'

/**
 * Resolution of transform layers (`composition: 'add'`) and of channels imposed by an action
 * simultaneous to a `move` segment (plan `transform-layer-composition-plan.md`, action 3).
 */

const scheduler: CodPlayFrameScheduler = { request: () => 1, cancel: () => undefined }

/** Compiles one story with a root list, an item with the given actions and its eventimes. */
function compile(
  actions: Record<string, unknown>,
  eventimes: readonly Record<string, unknown>[],
  initialStyle: Record<string, unknown> = { width: 10, height: 6 },
): CompiledScene {
  const scene = {
    id: 'layers',
    name: 'layers',
    stories: {
      main: {
        id: 'main',
        name: 'main',
        persos: [
          { id: 'root', name: 'root', type: 'list', initial: { move: '@root', tag: 'div' }, actions: {} },
          { id: 'other', name: 'other', type: 'list', initial: { move: '@root', tag: 'div' }, actions: {} },
          { id: 'item', name: 'item', type: 'tag', initial: { move: 'root', tag: 'div', style: initialStyle }, actions },
        ],
        eventimes,
      },
    },
  } as unknown as SceneDoc
  const build = new CodPlay({ frameScheduler: scheduler, pauseOnDocumentHidden: false }).build({ scene })
  if (!build.ok) throw new Error(JSON.stringify(build.diagnostics))
  return build.compiledScene
}

/** Resolved item at one instant. */
function itemAt(compiled: CompiledScene, timeMs: number) {
  return resolveScene(materializeScene(compiled, timeMs)).persos['main:item']!
}

describe('transform layer resolution', () => {
  it('resolves a layer from its identity without writing the state', () => {
    const compiled = compile(
      { pulse: { composition: 'add', style: { scale: { to: 1.2, duration: 400, ease: 'linear' }, opacity: 0.5 } } },
      [{ name: 'pulse', startAt: 100 }],
    )
    const item = itemAt(compiled, 300)
    expect(item.transform?.layers).toHaveLength(1)
    expect(item.transform?.layers[0]).toMatchObject({ rotate: 0, translate: [0, 0], orientToPath: false })
    expect(item.transform?.layers[0]!.scaleX).toBeCloseTo(1.1, 9)
    expect(item.transform?.layers[0]!.scaleY).toBeCloseTo(1.1, 9)
    const style = item.state.style as Record<string, unknown>
    expect(style.scale).toBeUndefined()
    expect(style.opacity).toBe(0.5)
    expect(item.state.composition).toBeUndefined()
  })

  it('drops a layer back to its identity: a finished out-and-back pulse leaves no layer', () => {
    const compiled = compile(
      { pulse: { composition: 'add', style: { scale: { to: 1.2, duration: 400, ease: 'linear(0, 1 50%, 0)' } } } },
      [{ name: 'pulse', startAt: 0 }, { name: 'pulse', startAt: 400 }],
    )
    // Second pulse at its peak: one layer, the first pulse is back to scale 1.
    expect(itemAt(compiled, 600).transform?.layers.map((layer) => layer.scaleX)).toEqual([1.2])
    // Both pulses finished: no layer, no transform data.
    expect(itemAt(compiled, 900).transform).toBeUndefined()
  })

  it('skips the layers of a resolution that serves only the structural order: same state and placement', () => {
    const compiled = compile(
      { pulse: { composition: 'add', style: { scale: { to: 1.2, duration: 400, ease: 'linear' }, opacity: 0.5 } } },
      [{ name: 'pulse', startAt: 100 }],
    )
    const materialized = materializeScene(compiled, 300)
    const full = resolveScene(materialized).persos['main:item']!
    const structural = resolveScene(materialized, {}, { transforms: false }).persos['main:item']!
    expect(full.transform?.layers).toHaveLength(1)
    expect(structural.transform).toBeUndefined()
    expect(structural.state).toEqual(full.state)
    expect(structural.placement).toEqual(full.placement)
  })

  it('keeps a layer when a later ordinary action replaces the same channel', () => {
    const compiled = compile(
      {
        spin: { composition: 'add', style: { rotate: { to: 20, duration: 1000, ease: 'linear' } } },
        tilt: { style: { rotate: 45 } },
      },
      [{ name: 'spin', startAt: 0 }, { name: 'tilt', startAt: 500 }],
    )
    const item = itemAt(compiled, 750)
    expect((item.state.style as Record<string, unknown>).rotate).toBe(45)
    expect(item.transform?.layers[0]!.rotate).toBeCloseTo(15, 9)
  })

  it('orders layers as the active actions and keeps their orientation flag', () => {
    const compiled = compile(
      {
        jump: { composition: 'add', orientToPath: true, style: { y: { to: -8, duration: 200, ease: 'linear' } } },
        pulse: { composition: 'add', style: { scale: { to: 2, duration: 200, ease: 'linear' } } },
      },
      [{ name: 'pulse', startAt: 100 }, { name: 'jump', startAt: 200 }],
    )
    const layers = itemAt(compiled, 300)!.transform!.layers
    expect(layers.map((layer) => layer.source.split('@')[0])).toEqual(['pulse', 'jump'])
    expect(layers[1]).toMatchObject({ orientToPath: true })
    expect(layers[1]!.translate[1]).toBeCloseTo(-4, 9)
  })

  it('reconstructs the same layer at the same instant (Seek = Play)', () => {
    const compiled = compile(
      { pulse: { composition: 'add', style: { scale: { from: 1, to: 1.5, duration: 400 } } } },
      [{ name: 'pulse', startAt: 0 }],
    )
    expect(itemAt(compiled, 250).transform).toEqual(itemAt(compiled, 250).transform)
    expect(itemAt(compiled, 0).transform?.layers[0]).toMatchObject({ scaleX: 1, scaleY: 1 })
  })

  it('detects the channels imposed by an action simultaneous to a move segment', () => {
    const compiled = compile(
      {
        travel: { move: { target: 'other', transition: { duration: 1000 } } },
        widen: { style: { width: { to: 14, duration: 500 }, rotate: { to: 45, duration: 300 } } },
        early: { style: { height: 9 } },
      },
      [{ name: 'early', startAt: 50 }, { name: 'travel', startAt: 100 }, { name: 'widen', startAt: 200 }],
    )
    expect(itemAt(compiled, 500).transform?.imposed).toEqual(['width', 'rotate'])
    expect(itemAt(compiled, 1200).transform).toBeUndefined()
    expect(itemAt(compiled, 150).transform).toEqual({ layers: [], imposed: [], moveSegment: true })
  })

  it('marks the translation declared by an action simultaneous to a move segment, kept in the state', () => {
    const compiled = compile(
      {
        travel: { move: { target: 'other', transition: { duration: 1000 } }, style: { y: 3 } },
        nudge: { style: { x: { from: 0, to: 5, duration: 300, ease: 'linear' } } },
      },
      [{ name: 'travel', startAt: 100 }, { name: 'nudge', startAt: 200 }],
    )
    const during = itemAt(compiled, 500)
    // `y` belongs to the action of the move: it is not a simultaneous declaration.
    expect(during.transform?.simultaneousTranslation).toEqual(['x'])
    expect((during.state.style as Record<string, unknown>).x).toBeDefined()
    expect(itemAt(compiled, 150).transform?.simultaneousTranslation).toBeUndefined()
    expect(itemAt(compiled, 1200).transform).toBeUndefined()
  })

  it('flags an active captured move segment, not a geometric one', () => {
    const compiled = compile(
      {
        travel: { move: { target: 'other', transition: { duration: 400 } } },
        slide: { move: { to: { x: 20, y: 0, w: 10, h: 6 }, transition: { duration: 400 } } },
      },
      [{ name: 'travel', startAt: 0 }, { name: 'slide', startAt: 1000 }],
    )
    expect(itemAt(compiled, 200).transform?.moveSegment).toBe(true)
    expect(itemAt(compiled, 400).transform).toBeUndefined()
    expect(itemAt(compiled, 1200).transform?.moveSegment).toBeUndefined()
    expect(itemAt(compiled, 1200).transform?.carrier).toBeDefined()
  })

  it('leaves a scene without layer nor move segment without transform data', () => {
    const compiled = compile({ tilt: { style: { rotate: { to: 45, duration: 300 } } } }, [{ name: 'tilt', startAt: 0 }])
    expect(itemAt(compiled, 100).transform).toBeUndefined()
  })
})

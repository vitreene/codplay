// @vitest-environment jsdom

import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import {
  createSelectionFrameV2,
  rotateSelectionFrameAffine,
  selectionFrameApparentScales,
  selectionFrameLocalToScene,
  type SelectionFrameDelta,
  type SelectionFrameV2CreationResult,
  type SelectionFrameV2Modifier,
  type SelectionFrameValue,
} from '../src/v2'

beforeAll(() => {
  if (typeof HTMLElement.prototype.setPointerCapture !== 'function') {
    const captured = new WeakMap<HTMLElement, Set<number>>()
    HTMLElement.prototype.setPointerCapture = function (pointerId: number): void {
      let ids = captured.get(this)
      if (ids === undefined) {
        ids = new Set()
        captured.set(this, ids)
      }
      ids.add(pointerId)
    }
    HTMLElement.prototype.hasPointerCapture = function (pointerId: number): boolean {
      return captured.get(this)?.has(pointerId) ?? false
    }
    HTMLElement.prototype.releasePointerCapture = function (pointerId: number): void {
      captured.get(this)?.delete(pointerId)
    }
  }
})

function pointerEvent(type: string, clientX: number, clientY: number, offsetX = clientX, offsetY = clientY): Event {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX, clientY })
  Object.defineProperty(event, 'pointerId', { value: 1 })
  Object.defineProperty(event, 'buttons', { value: type === 'pointerup' ? 0 : 1 })
  Object.defineProperty(event, 'offsetX', { value: offsetX })
  Object.defineProperty(event, 'offsetY', { value: offsetY })
  return event
}

function baseValue(): SelectionFrameValue {
  return { x: 80, y: 40, width: 160, height: 96, rotate: 0, scaleX: 1, scaleY: 1 }
}

function candidateFrom(base: SelectionFrameValue, delta: SelectionFrameDelta): SelectionFrameValue {
  if (delta.kind === 'move') return { ...base, x: base.x + delta.dx, y: base.y + delta.dy }
  if (delta.kind === 'rotate') return { ...base, rotate: (base.rotate ?? 0) + delta.dr }
  if (delta.kind === 'pivot') return { ...base, rotationOrigin: { fx: delta.fx, fy: delta.fy } }
  return {
    ...base,
    width: delta.handle.includes('e') ? base.width + delta.dx : base.width,
    height: delta.handle.includes('s') ? base.height + delta.dy : base.height,
  }
}

describe('createSelectionFrameV2', () => {
  let root: HTMLElement

  afterEach(() => {
    root?.remove()
  })

  it('affiche la valeur px fournie par l’éditeur et ne lit aucun node player', () => {
    root = document.createElement('div')
    document.body.append(root)
    const handle = createSelectionFrameV2({
      sceneRoot: root,
      onPreview: () => baseValue(),
      onCommit: () => {},
    })
    handle.setValue(baseValue())

    expect(handle.element.dataset.selectionFrame).toBe('v2')
    expect(handle.element.style.display).toBe('')
    expect(handle.element.style.left).toBe('80px')
    expect(handle.element.style.top).toBe('40px')
    expect(handle.element.style.width).toBe('160px')
    expect(handle.element.style.height).toBe('96px')
    expect(root.querySelectorAll('[data-selection-frame-handle]')).toHaveLength(8)

    handle.setSuspended(true)
    expect(handle.element.style.display).toBe('none')
    handle.setSuspended(false)
    expect(handle.element.style.display).toBe('')
    handle.destroy()
  })

  it('émet un delta px de déplacement puis commit la dernière valeur acceptée', () => {
    root = document.createElement('div')
    document.body.append(root)
    const base = baseValue()
    const deltas: SelectionFrameDelta[] = []
    const commits: SelectionFrameValue[] = []
    const handle = createSelectionFrameV2({
      sceneRoot: root,
      onPreview: (delta) => {
        deltas.push(delta)
        return candidateFrom(base, delta)
      },
      onCommit: (value) => commits.push(value),
    })
    handle.setValue(base)

    handle.element.dispatchEvent(pointerEvent('pointerdown', 100, 100))
    handle.element.dispatchEvent(pointerEvent('pointermove', 124, 108))
    handle.element.dispatchEvent(pointerEvent('pointerup', 124, 108))

    expect(deltas.some((delta) => delta.kind === 'move' && delta.dx === 24 && delta.dy === 8)).toBe(true)
    expect(commits.at(-1)).toMatchObject({ x: 104, y: 48, width: 160, height: 96 })
    expect(handle.isGestureActive()).toBe(false)
    handle.destroy()
  })

  it('émet un delta px de resize depuis la poignée sud-est', () => {
    root = document.createElement('div')
    document.body.append(root)
    const base = baseValue()
    const deltas: SelectionFrameDelta[] = []
    const handle = createSelectionFrameV2({
      sceneRoot: root,
      onPreview: (delta) => {
        deltas.push(delta)
        return candidateFrom(base, delta)
      },
      onCommit: () => {},
    })
    handle.setValue(base)
    const southEast = root.querySelector<HTMLElement>('[data-selection-frame-handle="se"]')!

    southEast.dispatchEvent(pointerEvent('pointerdown', 240, 136))
    southEast.dispatchEvent(pointerEvent('pointermove', 280, 160))
    southEast.dispatchEvent(pointerEvent('pointerup', 280, 160))

    expect(deltas.some((delta) => delta.kind === 'resize' && delta.handle === 'se' && delta.dx === 40 && delta.dy === 24)).toBe(true)
    handle.destroy()
  })

  it('affiche un axe central, une aiguille et émet une rotation en degrés', () => {
    root = document.createElement('div')
    document.body.append(root)
    Object.defineProperty(root, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ left: 10, top: 20, width: 600, height: 400, right: 610, bottom: 420 }),
    })
    const base = baseValue()
    const deltas: SelectionFrameDelta[] = []
    const commits: SelectionFrameValue[] = []
    const handle = createSelectionFrameV2({
      sceneRoot: root,
      onPreview: (delta) => {
        deltas.push(delta)
        return candidateFrom(base, delta)
      },
      onCommit: (value) => commits.push(value),
    })
    handle.setValue(base)

    const pivot = root.querySelector<HTMLElement>('[data-selection-frame-pivot]')!
    const tip = root.querySelector<HTMLElement>('[data-selection-frame-needle-tip]')!
    const line = root.querySelector<HTMLElement>('[data-selection-frame-needle]')!
    expect(pivot.style.left).toBe('80px')
    expect(pivot.style.top).toBe('48px')
    expect(tip.style.top).toBe('12px')
    expect(line.style.width).toBe('36px')
    expect(handle.element.style.transformOrigin).toBe('50% 50%')

    // The resting tip is above the center. Moving it to the right describes +90° around the axis.
    tip.dispatchEvent(pointerEvent('pointerdown', 170, 72))
    tip.dispatchEvent(pointerEvent('pointermove', 242, 108))
    expect(Number.parseFloat(line.style.width)).toBeGreaterThan(36)
    tip.dispatchEvent(pointerEvent('pointerup', 242, 108))

    expect(deltas.some((delta) => delta.kind === 'rotate' && delta.dr === 90)).toBe(true)
    expect(commits.at(-1)).toMatchObject({ rotate: 90 })
    expect(handle.isGestureActive()).toBe(false)
    handle.destroy()
  })

  it('uses and preserves the complete affine projection while rotating around an off-center axis', () => {
    root = document.createElement('div')
    document.body.append(root)
    Object.defineProperty(root, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ left: 10, top: 20, width: 600, height: 400, right: 610, bottom: 420 }),
    })
    const base: SelectionFrameValue = {
      x: 80,
      y: 40,
      width: 120,
      height: 80,
      rotate: 14.036243467926479,
      rotationOrigin: { fx: 0.2, fy: 0.75 },
      affineProjection: {
        origin: { x: 50, y: 26.5 },
        matrix: { a: 1, b: 0.25, c: 0.5, d: 1.125 },
      },
    }
    const deltas: SelectionFrameDelta[] = []
    let candidate: SelectionFrameValue = base
    const handle = createSelectionFrameV2({
      sceneRoot: root,
      onPreview: (delta) => {
        deltas.push(delta)
        candidate = delta.kind === 'rotate'
          ? rotateSelectionFrameAffine(base, (base.rotate ?? 0) + delta.dr)
          : base
        return candidate
      },
      onCommit: () => {},
    })
    handle.setValue(base)

    const tip = root.querySelector<HTMLElement>('[data-selection-frame-needle-tip]')!
    // The angle is measured in the box the frame is drawn in, at its apparent size.
    const scales = selectionFrameApparentScales(base)
    const pivotX = base.rotationOrigin!.fx * base.width * scales.x
    const pivotY = base.rotationOrigin!.fy * base.height * scales.y
    const sceneOf = (x: number, y: number) => selectionFrameLocalToScene(base, x / scales.x, y / scales.y)
    const start = sceneOf(pivotX, pivotY - 36)
    const radians = 45 * Math.PI / 180
    const end = sceneOf(pivotX + Math.sin(radians) * 36, pivotY - Math.cos(radians) * 36)
    tip.dispatchEvent(pointerEvent('pointerdown', start.x + 10, start.y + 20))
    tip.dispatchEvent(pointerEvent('pointermove', end.x + 10, end.y + 20))

    expect(deltas.at(-1)).toEqual({ kind: 'rotate', dr: 45 })
    expect(handle.element.style.left).toBe(`${candidate.affineProjection!.origin.x}px`)
    expect(handle.element.style.top).toBe(`${candidate.affineProjection!.origin.y}px`)
    expect(handle.element.style.transformOrigin).toBe('0 0')
    // The rendered box is the apparent one: its corners are those of the complete affine.
    const [ra, rb, rc, rd] = handle.element.style.transform.match(/matrix\(([^)]+)\)/)![1]!.split(',').map(Number) as [number, number, number, number]
    const renderedWidth = Number.parseFloat(handle.element.style.width)
    const renderedHeight = Number.parseFloat(handle.element.style.height)
    const { a, b, c, d } = candidate.affineProjection!.matrix
    expect(ra * renderedWidth).toBeCloseTo(a * candidate.width)
    expect(rb * renderedWidth).toBeCloseTo(b * candidate.width)
    expect(rc * renderedHeight).toBeCloseTo(c * candidate.height)
    expect(rd * renderedHeight).toBeCloseTo(d * candidate.height)
    tip.dispatchEvent(pointerEvent('pointercancel', end.x + 10, end.y + 20))
    handle.destroy()
  })

  it('shows a scaled box at its apparent size, without scaling the frame or its handles', () => {
    root = document.createElement('div')
    document.body.append(root)
    const handle = createSelectionFrameV2({ sceneRoot: root, onPreview: () => null, onCommit: () => {} })
    const turn = Math.PI / 6
    handle.setValue({
      x: 0,
      y: 0,
      width: 100,
      height: 50,
      affineProjection: {
        origin: { x: 40, y: 30 },
        matrix: { a: 2 * Math.cos(turn), b: 2 * Math.sin(turn), c: -3 * Math.sin(turn), d: 3 * Math.cos(turn) },
      },
    })
    expect(Number.parseFloat(handle.element.style.width)).toBeCloseTo(200)
    expect(Number.parseFloat(handle.element.style.height)).toBeCloseTo(150)
    const [a, b, c, d] = handle.element.style.transform.match(/matrix\(([^)]+)\)/)![1]!.split(',').map(Number) as [number, number, number, number]
    expect([a, b, c, d].map((value) => +value.toFixed(6))).toEqual(
      [Math.cos(turn), Math.sin(turn), -Math.sin(turn), Math.cos(turn)].map((value) => +value.toFixed(6)),
    )

    handle.setValue({ x: 10, y: 20, width: 100, height: 50, scaleX: 2, scaleY: 0.5, rotationOrigin: { fx: 0.25, fy: 0.5 } })
    expect(handle.element.style.width).toBe('200px')
    expect(handle.element.style.height).toBe('25px')
    // The axis stays on the scene point it has on the local box: (35, 45).
    expect(Number.parseFloat(handle.element.style.left) + 0.25 * 200).toBeCloseTo(35)
    expect(Number.parseFloat(handle.element.style.top) + 0.5 * 25).toBeCloseTo(45)
    expect(handle.element.style.transform).toBe('rotate(0deg) scale(1, 1)')
    handle.destroy()
  })

  it('déplace l’axe par fractions locales et magnétise un repère caractéristique', () => {
    root = document.createElement('div')
    document.body.append(root)
    Object.defineProperty(root, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ left: 10, top: 20, width: 600, height: 400, right: 610, bottom: 420 }),
    })
    const base = baseValue()
    const deltas: SelectionFrameDelta[] = []
    const handle = createSelectionFrameV2({
      sceneRoot: root,
      onPreview: (delta) => {
        deltas.push(delta)
        return candidateFrom(base, delta)
      },
      onCommit: () => {},
    })
    handle.setValue(base)
    const pivot = root.querySelector<HTMLElement>('[data-selection-frame-pivot]')!

    pivot.dispatchEvent(pointerEvent('pointerdown', 170, 108))
    // Local (0, 0) is the top-left of the untransformed frame. A point within the 8px
    // magnet radius of it is emitted as the exact characteristic point.
    pivot.dispatchEvent(pointerEvent('pointermove', 91, 61))
    pivot.dispatchEvent(pointerEvent('pointerup', 91, 61))

    expect(deltas.some((delta) => delta.kind === 'pivot' && delta.fx === 0 && delta.fy === 0)).toBe(true)
    expect(root.querySelector<HTMLElement>('[data-selection-frame-handle="nw"]')!.style.display).toBe('none')
    expect(pivot.style.left).toBe('0px')
    expect(pivot.style.top).toBe('0px')
    handle.destroy()
  })

  it('compose un modifieur indépendant sans mélanger ses contrôles au cadre de base', () => {
    root = document.createElement('div')
    document.body.append(root)
    const updates: Array<SelectionFrameValue | null> = []
    const node = document.createElement('div')
    node.setAttribute('data-test-selection-modifier', '')
    const modifier: SelectionFrameV2Modifier = {
      name: 'test-capability',
      mount: (context) => {
        context.frame.append(node)
        return {
          update: (value) => updates.push(value),
          reset: () => updates.push(null),
          isGestureActive: () => false,
          ownsTarget: (target) => target === node,
          destroy: () => node.remove(),
        }
      },
    }
    const previews: SelectionFrameDelta[] = []
    const handle = createSelectionFrameV2({
      sceneRoot: root,
      modifiers: [modifier],
      onPreview: (delta) => {
        previews.push(delta)
        return baseValue()
      },
      onCommit: () => {},
    })
    handle.setValue(baseValue())

    expect(root.querySelector('[data-test-selection-modifier]')).toBe(node)
    expect(root.querySelector('[data-selection-frame-pivot]')).toBeNull()
    expect(updates.at(-1)).toEqual(baseValue())

    node.dispatchEvent(pointerEvent('pointerdown', 100, 100))
    node.dispatchEvent(pointerEvent('pointermove', 120, 100))
    node.dispatchEvent(pointerEvent('pointerup', 120, 100))
    expect(previews).toHaveLength(0)

    handle.setValue(null)
    expect(updates.at(-1)).toBeNull()
    handle.destroy()
  })

  it('trace un rectangle libre local et ne l’émet qu’au relâché', () => {
    root = document.createElement('div')
    document.body.append(root)
    Object.defineProperties(root, {
      clientWidth: { configurable: true, value: 800 },
      clientHeight: { configurable: true, value: 450 },
    })
    const created: SelectionFrameV2CreationResult[] = []
    const handle = createSelectionFrameV2({
      sceneRoot: root,
      onPreview: () => baseValue(),
      onCommit: () => {},
      creation: { onCreate: (result) => created.push(result) },
    })
    handle.setValue(baseValue())
    handle.setCreationMode({ kind: 'free' })

    const surface = root.querySelector<HTMLElement>('[data-selection-frame-creation="v2"]')!
    expect(surface.style.cursor).toBe('crosshair')
    surface.dispatchEvent(pointerEvent('pointerdown', 100, 80, 20, 30))
    surface.dispatchEvent(pointerEvent('pointermove', 200, 140, 120, 90))
    expect(root.querySelector<HTMLElement>('[data-selection-frame-creation-preview]')!.style.width).toBe('100px')
    expect(created).toEqual([])
    surface.dispatchEvent(pointerEvent('pointerup', 200, 140, 120, 90))

    expect(created).toEqual([{ kind: 'rect', rect: { x: 20, y: 30, width: 100, height: 60 } }])
    expect(handle.element.style.display).toBe('none')
    handle.setCreationMode(null)
    expect(surface.style.cursor).toBe('')
    expect(handle.element.style.display).toBe('')
    handle.destroy()
  })

  it('accroche un tracé à la grille demandée et rejette un rectangle libre trop petit', () => {
    root = document.createElement('div')
    document.body.append(root)
    Object.defineProperties(root, {
      clientWidth: { configurable: true, value: 1600 },
      clientHeight: { configurable: true, value: 900 },
    })
    const created: SelectionFrameV2CreationResult[] = []
    const handle = createSelectionFrameV2({
      sceneRoot: root,
      onPreview: () => baseValue(),
      onCommit: () => {},
      creation: { onCreate: (result) => created.push(result), minTraceSizePx: 4 },
    })
    const surface = root.querySelector<HTMLElement>('[data-selection-frame-creation="v2"]')!
    handle.setCreationMode({ kind: 'grid', rows: 90, cols: 160 })
    surface.dispatchEvent(pointerEvent('pointerdown', 10, 20, 10, 20))
    surface.dispatchEvent(pointerEvent('pointermove', 40, 50, 40, 50))
    surface.dispatchEvent(pointerEvent('pointerup', 40, 50, 40, 50))
    expect(created).toEqual([{ kind: 'cell-area', area: { row: 3, col: 2, rowSpan: 3, colSpan: 3 } }])

    handle.setCreationMode({ kind: 'free' })
    surface.dispatchEvent(pointerEvent('pointerdown', 10, 10, 10, 10))
    surface.dispatchEvent(pointerEvent('pointermove', 12, 12, 12, 12))
    surface.dispatchEvent(pointerEvent('pointerup', 12, 12, 12, 12))
    expect(created).toHaveLength(1)
    handle.destroy()
  })

  it('annule le tracé actif si le pointeur est interrompu', () => {
    root = document.createElement('div')
    document.body.append(root)
    Object.defineProperties(root, {
      clientWidth: { configurable: true, value: 800 },
      clientHeight: { configurable: true, value: 450 },
    })
    const cancelled: boolean[] = []
    const created: SelectionFrameV2CreationResult[] = []
    const handle = createSelectionFrameV2({
      sceneRoot: root,
      onPreview: () => baseValue(),
      onCommit: () => {},
      creation: {
        onCreate: (result) => created.push(result),
        onCancel: () => cancelled.push(true),
      },
    })
    handle.setCreationMode({ kind: 'free' })
    const surface = root.querySelector<HTMLElement>('[data-selection-frame-creation="v2"]')!
    surface.dispatchEvent(pointerEvent('pointerdown', 10, 10, 10, 10))
    surface.dispatchEvent(pointerEvent('pointermove', 100, 100, 100, 100))
    surface.dispatchEvent(pointerEvent('pointercancel', 100, 100, 100, 100))

    expect(cancelled).toHaveLength(1)
    expect(created).toEqual([])
    expect(handle.isGestureActive()).toBe(false)
    handle.destroy()
  })
})

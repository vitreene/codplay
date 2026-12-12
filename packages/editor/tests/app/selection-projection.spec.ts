import { afterEach, describe, expect, it } from 'vitest'
import { createActor } from 'xstate'
import { DecorBridgeContext } from '../../src/app/bridges/decor-edit/bridge-context'
import type { Target } from '../../src/app/bridges/decor-edit/decor-target'
import { EditorCoordinationBridge } from '../../src/app/bridges/editor-coordination-bridge'
import { EditorPlayerCommandFacade } from '../../src/app/commands/editor-player-command-facade'
import { controllerMachine } from '../../src/app/controller/controller-machine'
import { EditorActionsFacade } from '../../src/app/facades/editor-actions-facade'
import { DecorEditorController } from '../../src/decor-editor/controller'
import { DEFAULT_PALETTE, DEFAULT_PRESETS } from '../../src/decor-editor/default-palette'
import { createMotionGeometryStore } from '../../src/motion-editor/geometry-store'

describe('SelectionProjection', () => {
  const frame = { x: 10, y: 20, width: 30, height: 40 }
  const target: Target = { itemId: 'item', keyframeId: null, contentId: null, writeDecorId: 'decor', itemType: 'bloc', isTemporary: false }
  let machine: ReturnType<typeof createActor<typeof controllerMachine>> | undefined
  afterEach(() => { machine?.stop(); machine = undefined })

  /** The projection of a real Decor bridge context, built on the real controller and coordination. */
  function projectionOfContext() {
    machine = createActor(controllerMachine).start()
    const catalogs = { presets: DEFAULT_PRESETS, palette: DEFAULT_PALETTE }
    const context = new DecorBridgeContext({
      machine,
      coordination: new EditorCoordinationBridge(machine, new EditorPlayerCommandFacade()),
      actions: new EditorActionsFacade(machine),
      options: {},
      catalogs,
      controller: new DecorEditorController(catalogs),
      motionGeometry: createMotionGeometryStore(),
    })
    return context.projection
  }

  it('follows a selected item with its three frames in one change, and forgets them all when cleared, keeping the trajectory segment', () => {
    const projection = projectionOfContext()
    projection.follow(target, { logicalFrame: frame, authorFrame: frame, displayFrame: frame })
    projection.setActiveMotion({ itemId: 'item' } as NonNullable<typeof projection.activeMotion>)
    expect([projection.target, projection.authorFrame, projection.displayFrame, projection.logicalFrame]).toEqual([target, frame, frame, frame])

    projection.clear()

    expect([projection.target, projection.authorFrame, projection.displayFrame, projection.logicalFrame]).toEqual([null, null, null, null])
    expect(projection.activeMotion).not.toBeNull()
  })

  it('keeps the pixel and the logical author frames together when an edited frame is shown', () => {
    const projection = projectionOfContext()
    const displayed = { ...frame, x: 12 }
    projection.showEditedFrame(frame, 1000, displayed)
    expect(projection.authorFrame).toEqual(frame)
    expect(projection.displayFrame).toEqual(displayed)
    expect(projection.logicalFrame).toEqual({ x: 1, y: 2, width: 3, height: 4 })
  })

  it('starts empty', () => {
    const projection = projectionOfContext()
    expect([projection.target, projection.authorFrame, projection.displayFrame, projection.logicalFrame, projection.activeMotion]).toEqual([null, null, null, null, null])
  })
})

import { createActor } from 'xstate'
import { describe, expect, it } from 'vitest'
import { projectEditorLockMachine } from './project-editor-lock-machine'

describe('project editor lock machine', () => {
  it('models waiting, grant, failed and successful suspension, loss, and reacquisition', () => {
    const actor = createActor(projectEditorLockMachine).start()
    expect(actor.getSnapshot().matches({ window: 'stopped' })).toBe(true)

    actor.send({ type: 'START' })
    actor.send({ type: 'ACCESS.REQUEST' })
    expect(actor.getSnapshot().matches({ access: 'waiting' })).toBe(true)

    actor.send({ type: 'ACCESS.GRANT.START' })
    expect(actor.getSnapshot().matches({ access: 'granting' })).toBe(true)
    actor.send({ type: 'ACCESS.GRANT.DENIED' })
    expect(actor.getSnapshot().matches({ access: 'waiting' })).toBe(true)

    actor.send({ type: 'ACCESS.UNWANT' })
    actor.send({ type: 'ACCESS.GRANT.START' })
    actor.send({ type: 'ACCESS.GRANT.SUCCEEDED' })
    expect(actor.getSnapshot().matches({ access: 'active' })).toBe(true)

    actor.send({ type: 'ACCESS.SUSPEND.START' })
    actor.send({ type: 'ACCESS.SUSPEND.FAILED' })
    expect(actor.getSnapshot().matches({ access: { active: 'releaseFailed' } })).toBe(true)
    actor.send({ type: 'ACCESS.SUSPEND.START' })
    actor.send({ type: 'ACCESS.SUSPEND.SUCCEEDED' })
    expect(actor.getSnapshot().matches({ access: 'idle' })).toBe(true)

    actor.send({ type: 'ACCESS.REQUEST' })
    actor.send({ type: 'ACCESS.GRANT.START' })
    actor.send({ type: 'ACCESS.GRANT.SUCCEEDED' })
    actor.send({ type: 'ACCESS.LOST.START' })
    expect(actor.getSnapshot().matches({ access: 'lost' })).toBe(true)
    actor.send({ type: 'ACCESS.LOST.COMPLETE' })
    expect(actor.getSnapshot().matches({ access: 'waiting' })).toBe(true)
    actor.send({ type: 'STOP' })
    expect(actor.getSnapshot().matches({ window: 'stopped' })).toBe(true)
    actor.stop()
  })

  it('keeps the file-picker access exception until its event and handoff finish', () => {
    const actor = createActor(projectEditorLockMachine).start()
    actor.send({ type: 'PICKER.OPEN' })
    actor.send({ type: 'PICKER.HANDOFF' })
    expect(actor.getSnapshot().matches({ filePicker: 'awaitingEvent' })).toBe(true)
    expect(actor.getSnapshot().context.filePickerHandoffPending).toBe(true)

    actor.send({ type: 'PICKER.EVENT' })
    expect(actor.getSnapshot().matches({ filePicker: 'eventReceived' })).toBe(true)
    actor.send({ type: 'PICKER.FINISH' })
    expect(actor.getSnapshot().matches({ filePicker: 'closed' })).toBe(true)
    expect(actor.getSnapshot().context.filePickerHandoffPending).toBe(false)
    actor.stop()
  })
})

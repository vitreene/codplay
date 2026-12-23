import { describe, expect, it } from 'vitest'
import { RuntimeUndoLog } from '../src/runtime/undo-log'

describe('RuntimeUndoLog', () => {
  it('runs the undos from the latest to the oldest and drops the held effects on rollback', async () => {
    const log = new RuntimeUndoLog()
    const calls: string[] = []
    log.begin()
    log.record(() => { calls.push('undo 1') })
    log.record(async () => { calls.push('undo 2') })
    log.onCommit(() => { calls.push('effect') })

    await log.rollback()

    expect(calls).toEqual(['undo 2', 'undo 1'])
    expect(log.isOpen).toBe(false)
  })

  it('runs the held effects in order and drops the undos on commit', async () => {
    const log = new RuntimeUndoLog()
    const calls: string[] = []
    log.begin()
    log.record(() => { calls.push('undo') })
    log.onCommit(() => { calls.push('effect 1') })
    log.onCommit(() => { calls.push('effect 2') })

    log.commit()
    await log.rollback()

    expect(calls).toEqual(['effect 1', 'effect 2'])
  })

  it('behaves as if there were no log while no attempt is open', () => {
    const log = new RuntimeUndoLog()
    const calls: string[] = []

    log.record(() => { calls.push('undo') })
    log.onCommit(() => { calls.push('effect') })

    expect(calls).toEqual(['effect'])
  })

  it('keeps undoing after a failing undo and throws the first failure', async () => {
    const log = new RuntimeUndoLog()
    const calls: string[] = []
    log.begin()
    log.record(() => { calls.push('undo 1') })
    log.record(() => { throw new Error('undo 2 failed') })
    log.record(() => { calls.push('undo 3') })

    await expect(log.rollback()).rejects.toThrow('undo 2 failed')
    expect(calls).toEqual(['undo 3', 'undo 1'])
  })

  it('refuses two overlapping attempts and forgets an abandoned one', () => {
    const log = new RuntimeUndoLog()
    log.begin()
    expect(() => log.begin()).toThrow('déjà ouverte')

    log.abandon()
    expect(log.isOpen).toBe(false)
    expect(() => log.begin()).not.toThrow()
  })
})

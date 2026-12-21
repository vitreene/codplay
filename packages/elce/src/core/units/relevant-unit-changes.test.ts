import { describe, expect, it } from 'vitest'
import type { UnitControllerLike } from './controller-unit-change-source'
import { RelevantUnitChanges } from './relevant-unit-changes'
import { UnitStore } from './unit-store'

/** A controller double that owns a store and publishes a snapshot after a transaction, like the real one. */
class TestController implements UnitControllerLike {
  public store = new UnitStore([
    { kind: 'page', validate: () => undefined },
    { kind: 'bdc', validate: () => undefined },
  ])
  private readonly listeners = new Set<() => void>()

  public getSnapshot() {
    return { context: { units: { units: this.store } } }
  }

  public subscribe(listener: () => void) {
    this.listeners.add(listener)
    return { unsubscribe: () => { this.listeners.delete(listener) } }
  }

  /** Runs a transaction, then publishes the snapshot. */
  public write(key: string, value: unknown): void {
    this.store.transact((tx) => tx.write(key, value))
    for (const listener of [...this.listeners]) listener()
  }

  /** Replaces the whole store, as opening a document does. */
  public replace(): void {
    this.store = new UnitStore([{ kind: 'page', validate: () => undefined }, { kind: 'bdc', validate: () => undefined }])
    for (const listener of [...this.listeners]) listener()
  }
}

describe('RelevantUnitChanges', () => {
  it('calls back after the snapshot only for a commit that touches a followed kind', () => {
    const controller = new TestController()
    let calls = 0
    new RelevantUnitChanges(controller, ['page'], () => { calls += 1 })

    controller.write('bdc:b1', 'text')
    expect(calls).toBe(0)
    controller.write('page:p1', 'name')
    expect(calls).toBe(1)
    controller.write('bdc:b1', 'more text')
    expect(calls).toBe(1)
  })

  it('calls back for an exact followed key without notifying for other keys of that kind', () => {
    const controller = new TestController()
    let calls = 0
    new RelevantUnitChanges(controller, [], () => { calls += 1 }, ['bdc:b1'])

    controller.write('bdc:b2', 'other section')
    expect(calls).toBe(0)
    controller.write('bdc:b1', 'selected section')
    expect(calls).toBe(1)
  })

  it('calls back when the store is replaced and stops when asked', () => {
    const controller = new TestController()
    let calls = 0
    const follower = new RelevantUnitChanges(controller, ['page'], () => { calls += 1 })

    controller.replace()
    expect(calls).toBe(1)
    follower.stop()
    controller.write('page:p1', 'name')
    expect(calls).toBe(1)
  })
})

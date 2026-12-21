// @vitest-environment jsdom
import { describe, expect, it, onTestFinished } from 'vitest'
import type { Handle } from 'remix/component'
import { render } from 'remix/component/test'
import type { UnitControllerLike } from '../../units/controller-unit-change-source'
import { UnitStore } from '../../units/unit-store'
import { IsolatedRegion } from './isolated-region'

/** A controller double that owns a store and publishes a snapshot after each transaction, like the real one. */
class TestController implements UnitControllerLike {
  private readonly store = new UnitStore([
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

  /** Reads one unit. */
  public read(key: string): unknown {
    return this.store.read(key)
  }
}

describe('IsolatedRegion', () => {
  /** Mounts a region that shows the `page:p1` unit and counts its draws. */
  function mount(controller: TestController, signature: readonly unknown[]) {
    const draws = { count: 0 }
    const rendered = render(<IsolatedRegion
      id="region"
      controller={controller}
      kinds={['page']}
      signature={signature}
      render={() => {
        draws.count += 1
        return <p id="shown">{String(controller.read('page:p1') ?? '')}</p>
      }}
    />)
    return { rendered, draws }
  }

  it('draws its content in its own root and redraws only for a commit on a unit kind it shows', async () => {
    const controller = new TestController()
    controller.write('page:p1', 'first')
    const { rendered, draws } = mount(controller, ['a'])
    onTestFinished(() => rendered.cleanup())

    expect(rendered.$('#region #shown')?.textContent).toBe('first')
    const afterMount = draws.count

    controller.write('bdc:b1', 'text')
    expect(draws.count).toBe(afterMount)
    controller.write('page:p1', 'second')
    expect(draws.count).toBe(afterMount + 1)
    expect(rendered.$('#shown')?.textContent).toBe('second')
  })

  it('redraws when the signature the parent passes changes, and not when it stays the same', async () => {
    const controller = new TestController()
    const draws = { count: 0 }
    const parent = { signature: 'a', update: (): Promise<unknown> => Promise.resolve() }
    function Parent(handle: Handle) {
      parent.update = () => handle.update()
      return () => <IsolatedRegion
        id="region"
        controller={controller}
        kinds={['page']}
        signature={[parent.signature]}
        render={() => { draws.count += 1; return <p id="shown" /> }}
      />
    }
    const rendered = render(<Parent />)
    onTestFinished(() => rendered.cleanup())
    const afterMount = draws.count

    await rendered.act(() => parent.update())
    expect(draws.count).toBe(afterMount)

    parent.signature = 'b'
    await rendered.act(() => parent.update())
    expect(draws.count).toBe(afterMount + 1)
  })

  it('redraws for an exact unit key without redrawing for another key of the same kind', () => {
    const controller = new TestController()
    const draws = { count: 0 }
    const rendered = render(<IsolatedRegion
      id="selected-unit-region"
      controller={controller}
      kinds={[]}
      keys={['page:p1']}
      signature={[]}
      render={() => { draws.count += 1; return <p id="shown">{String(controller.read('page:p1') ?? '')}</p> }}
    />)
    onTestFinished(() => rendered.cleanup())
    const afterMount = draws.count

    controller.write('page:p2', 'other page')
    expect(draws.count).toBe(afterMount)
    controller.write('page:p1', 'selected page')
    expect(draws.count).toBe(afterMount + 1)
    expect(rendered.$('#shown')?.textContent).toBe('selected page')
  })
})

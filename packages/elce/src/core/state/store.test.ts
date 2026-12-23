import { describe, expect, it, vi } from 'vitest'
import { Emitter } from './emitter'
import { Store } from './store'

describe('Store', () => {
  it('merges state patches and notifies only subscribers whose selected value changed', () => {
    const store = new Store<{ selectedPageId: string; dropTarget: string | null }>({ selectedPageId: 'page-a', dropTarget: null })
    const allChanges = vi.fn()
    const pageChanges = vi.fn()
    store.subscribe(allChanges)
    store.subscribeTo((state) => state.selectedPageId, pageChanges)

    store.setState({ dropTarget: 'page-b' })
    expect(store.getState()).toEqual({ selectedPageId: 'page-a', dropTarget: 'page-b' })
    expect(allChanges).toHaveBeenCalledTimes(1)
    expect(pageChanges).not.toHaveBeenCalled()

    store.setState((state) => ({ selectedPageId: state.selectedPageId }))
    expect(allChanges).toHaveBeenCalledTimes(1)

    store.setState({ selectedPageId: 'page-b' })
    expect(pageChanges).toHaveBeenCalledWith('page-b', 'page-a')
    expect(allChanges).toHaveBeenCalledTimes(2)
  })
})

describe('Emitter', () => {
  it('notifies current listeners once and removes an unsubscribed listener', () => {
    const emitter = new Emitter<string>()
    const listener = vi.fn()
    const stop = emitter.subscribe(listener)

    emitter.emit('first')
    stop()
    emitter.emit('second')

    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenCalledWith('first')
  })
})

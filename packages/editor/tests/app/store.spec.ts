import { describe, expect, it } from 'vitest'
import { Emitter } from '../../src/app/store/emitter'
import { Store } from '../../src/app/store/store'

describe('Store', () => {
  it('holds a state and replaces it, never mutating the one a reader holds', () => {
    const store = new Store({ count: 1, label: 'a' })
    const before = store.getState()
    store.setState({ count: 2 })
    expect(store.getState()).toEqual({ count: 2, label: 'a' })
    expect(before).toEqual({ count: 1, label: 'a' })
  })

  it('merges a change given as a function of the current state', () => {
    const store = new Store({ count: 1 })
    store.setState((state) => ({ count: state.count + 1 }))
    expect(store.getState().count).toBe(2)
  })

  it('notifies the followers once per change, with the previous state', () => {
    const store = new Store({ count: 0, label: 'a' })
    const seen: string[] = []
    store.subscribe((state, previous) => seen.push(`${previous.count}->${state.count}${state.label}`))
    store.setState({ count: 1, label: 'b' })
    expect(seen).toEqual(['0->1b'])
  })

  it('notifies nobody when nothing differs', () => {
    const store = new Store({ count: 0 })
    let calls = 0
    store.subscribe(() => { calls += 1 })
    store.setState({ count: 0 })
    store.setState({})
    expect(calls).toBe(0)
  })

  it('lets a follower stop following', () => {
    const store = new Store({ count: 0 })
    let calls = 0
    const stop = store.subscribe(() => { calls += 1 })
    store.setState({ count: 1 })
    stop()
    store.setState({ count: 2 })
    expect(calls).toBe(1)
  })

  it('follows one part of the state, and only when that part changes', () => {
    const store = new Store({ count: 0, label: 'a' })
    const seen: Array<[string, string]> = []
    store.subscribeTo((state) => state.label, (label, previous) => seen.push([previous, label]))
    store.setState({ count: 5 })
    store.setState({ label: 'b' })
    expect(seen).toEqual([['a', 'b']])
  })

  it('lets a follower unsubscribe while the followers are being notified', () => {
    const store = new Store({ count: 0 })
    const calls: string[] = []
    const stopFirst = store.subscribe(() => { calls.push('first'); stopFirst() })
    store.subscribe(() => calls.push('second'))
    store.setState({ count: 1 })
    store.setState({ count: 2 })
    expect(calls).toEqual(['first', 'second', 'second'])
  })
})

describe('Emitter', () => {
  it('tells every listener what was announced, in the order they listened', () => {
    const channel = new Emitter<[string, number]>()
    const seen: string[] = []
    channel.on((name, count) => seen.push(`a:${name}${count}`))
    channel.on((name, count) => seen.push(`b:${name}${count}`))
    channel.emit('x', 1)
    expect(seen).toEqual(['a:x1', 'b:x1'])
  })

  it('stops telling a listener that stopped listening, and every listener once cleared', () => {
    const channel = new Emitter()
    let calls = 0
    const stop = channel.on(() => { calls += 1 })
    channel.on(() => { calls += 10 })
    channel.emit()
    stop()
    channel.emit()
    channel.clear()
    channel.emit()
    expect(calls).toBe(21)
  })
})

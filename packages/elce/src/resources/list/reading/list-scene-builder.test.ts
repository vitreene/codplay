import { describe, expect, it } from 'vitest'
import { executeStrapsSequentially } from 'codplay/runtime/player'
import { ListService } from '../domain/list-service'
import { ListSceneBuilder } from './list-scene-builder'

describe('List scene builder', () => {
  it('applies the shared interval before the first row and keeps reveal waits as planned CodPlay events', async () => {
    const list = new ListService().createDefault('row-first')
    const configuredList = {
      ...list,
      intervalMs: 250,
      rows: [
        { id: 'row-first', text: 'Première ligne', delayMs: null },
        { id: 'row-second', text: 'Deuxième ligne', delayMs: null },
      ],
    }
    const build = new ListSceneBuilder().build({
      list: configuredList,
      idPrefix: 'test',
      partId: 'test:list',
      entryEventName: 'card:enter',
      entryTriggerMode: 'live',
      exitEventName: 'card:leave',
    })

    const result = await executeStrapsSequentially(
      ['test:list:reveal'],
      build.straps,
      { event: { name: 'card:enter', applyAtMs: 0 }, state: build.state, meta: {} },
    )

    expect(result).toEqual({
      events: [],
      updates: [{ 'test:list:pending-reveals': [250, 500] }],
      planned: [
        {
          offsetMs: 250,
          step: { event: { name: 'test:list:row:row-first:reveal' } },
        },
        {
          offsetMs: 500,
          step: { event: { name: 'test:list:row:row-second:reveal' } },
        },
      ],
      warnings: [],
      issues: [],
    })

    const exited = await executeStrapsSequentially(['test:list:reveal'], build.straps, {
      event: { name: 'card:leave', applyAtMs: 100 },
      state: { ...build.state, ...result.updates[0] },
      meta: {},
    })
    expect(exited.issues).toEqual([])
    expect(exited.planned).toEqual([
      { offsetMs: 150, step: { event: { name: 'test:list:row:row-first:hide' } } },
      { offsetMs: 150, step: { event: { name: 'test:list:row:row-second:hide' } } },
      { offsetMs: 400, step: { event: { name: 'test:list:row:row-first:hide' } } },
      { offsetMs: 400, step: { event: { name: 'test:list:row:row-second:hide' } } },
    ])

    const reentered = await executeStrapsSequentially(['test:list:reveal'], build.straps, {
      event: { name: 'card:enter', applyAtMs: 200 },
      state: { ...build.state, ...exited.updates[0] },
      meta: {},
    })
    expect(reentered.issues).toEqual([])
    expect(reentered.updates).toEqual([{ 'test:list:pending-reveals': [250, 450, 500, 700] }])
    expect(reentered.planned).toEqual([
      { offsetMs: 50, step: { event: { name: 'test:list:row:row-first:hide' } } },
      { offsetMs: 50, step: { event: { name: 'test:list:row:row-second:hide' } } },
      { offsetMs: 300, step: { event: { name: 'test:list:row:row-first:reveal' } } },
      { offsetMs: 300, step: { event: { name: 'test:list:row:row-second:hide' } } },
      ...result.planned,
    ])

    const compiled = new ListSceneBuilder().build({
      list: configuredList,
      idPrefix: 'test',
      partId: 'test:list',
      entryEventName: 'card:enter',
      entryTriggerMode: 'compiled-eventime',
    })
    expect(compiled.state).toEqual({})
    expect(compiled.straps).toEqual({})
    expect(compiled.listen).toEqual([])
    expect(compiled.revealEventimes).toEqual([
      { name: 'test:list:row:row-first:reveal', startAt: 250 },
      { name: 'test:list:row:row-second:reveal', startAt: 500 },
    ])
  })
})

import { describe, expect, it } from 'vitest'
import { LearningPresentationDispatcher } from './learning-presentation-dispatcher'

/** Sends through a recorder and returns the names it received. */
function recorder() {
  const sent: string[] = []
  return { sent, send: (name: string) => async () => { sent.push(name) } }
}

describe('LearningPresentationDispatcher', () => {
  it('sends an entry once and skips it while its state is unchanged', async () => {
    const dispatcher = new LearningPresentationDispatcher()
    const { sent, send } = recorder()

    await dispatcher.sendIfChanged('scene-menu', 'main', 'page:a', { name: 'a', data: { locked: true } }, false, send('first'))
    await dispatcher.sendIfChanged('scene-menu', 'main', 'page:a', { name: 'a', data: { locked: true } }, false, send('again'))
    await dispatcher.sendIfChanged('scene-menu', 'main', 'page:a', { name: 'a', data: { locked: false } }, false, send('changed'))

    expect(sent).toEqual(['first', 'changed'])
  })

  it('skips an entry never sent whose state is the baseline, but sends it back after a change', async () => {
    const dispatcher = new LearningPresentationDispatcher()
    const { sent, send } = recorder()

    await dispatcher.sendIfChanged('scene-menu', 'main', 'page:a', { name: 'a', data: { n: 1 } }, true, send('baseline'))
    await dispatcher.sendIfChanged('scene-menu', 'main', 'page:a', { name: 'a', data: { n: 2 } }, false, send('shown'))
    await dispatcher.sendIfChanged('scene-menu', 'main', 'page:a', { name: 'a', data: { n: 1 } }, true, send('reverted'))

    expect(sent).toEqual(['shown', 'reverted'])
  })

  it('sends a renamed title when the entry state remains at the broadcast baseline', async () => {
    const dispatcher = new LearningPresentationDispatcher()
    const { sent, send } = recorder()

    await dispatcher.sendIfChanged(
      'scene-menu', 'main', 'page:a',
      { name: 'page:a', data: { content: 'Avant', attr: { disabled: false } } },
      true,
      send('initial'),
    )
    await dispatcher.setBaseline('scene-menu', 'main', 'locked', send('locked'))
    await dispatcher.sendIfChanged(
      'scene-menu', 'main', 'page:a',
      { name: 'page:a', data: { content: 'Après', attr: { disabled: true } } },
      true,
      send('renamed'),
    )

    expect(sent).toEqual(['locked', 'renamed'])
  })

  it('broadcasts a baseline once, and forgets the entries of that scope only', async () => {
    const dispatcher = new LearningPresentationDispatcher()
    const { sent, send } = recorder()
    await dispatcher.sendIfChanged('scene-menu', 'main', 'page:a', { name: 'a' }, false, send('a'))
    await dispatcher.sendIfChanged('scene-menu', 'other', 'page:a', { name: 'a' }, false, send('other'))

    await dispatcher.setBaseline('scene-menu', 'main', 'locked', send('broadcast'))
    await dispatcher.setBaseline('scene-menu', 'main', 'locked', send('broadcast-again'))
    await dispatcher.sendIfChanged('scene-menu', 'main', 'page:a', { name: 'a' }, false, send('a-after'))
    await dispatcher.sendIfChanged('scene-menu', 'other', 'page:a', { name: 'a' }, false, send('other-after'))

    expect(sent).toEqual(['a', 'other', 'broadcast', 'a-after'])
    expect(dispatcher.baselineOf('scene-menu', 'main')).toBe('locked')
    expect(dispatcher.baselineOf('scene-menu', 'other')).toBe('authored')
  })

  it('shows the authored state again once its scene is forgotten', async () => {
    const dispatcher = new LearningPresentationDispatcher()
    const { sent, send } = recorder()
    await dispatcher.setBaseline('scene-menu', 'main', 'locked', send('broadcast'))
    await dispatcher.sendIfChanged('scene-menu', 'main', 'page:a', { name: 'a' }, false, send('a'))

    dispatcher.forget('scene-menu')
    await dispatcher.sendIfChanged('scene-menu', 'main', 'page:a', { name: 'a' }, false, send('a-again'))

    expect(dispatcher.baselineOf('scene-menu', 'main')).toBe('authored')
    expect(sent).toEqual(['broadcast', 'a', 'a-again'])
  })
})

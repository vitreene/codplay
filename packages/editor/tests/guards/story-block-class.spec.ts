import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { STORY_BLOCK_CLASS, STORY_FRAME_CLASS, STORY_VEIL_CLASS } from '../../src/builder-v2/story-blocks'

const SOURCE_DIRECTORY = join(import.meta.dirname, '..', '..', 'src')

/** Every stylesheet under `src/`, as a path relative to it. */
function stylesheets(directory = SOURCE_DIRECTORY): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    return entry.isDirectory() ? stylesheets(path) : path.endsWith('.css') ? [relative(SOURCE_DIRECTORY, path)] : []
  })
}

describe('the classes of the story blocks of the stage', () => {
  it.each([STORY_BLOCK_CLASS, STORY_FRAME_CLASS, STORY_VEIL_CLASS])('%s is styled by no stylesheet of the interface, which shares the page with the scene', (name) => {
    const offenders = stylesheets()
      .filter((path) => readFileSync(join(SOURCE_DIRECTORY, path), 'utf8').includes(`.${name}`))
    expect(offenders).toEqual([])
  })
})

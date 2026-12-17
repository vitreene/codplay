import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { matchesAny } from './glob.mjs'

describe('glob', () => {
  it('« **/*.tsx » couvre tous les niveaux, racine comprise', () => {
    assert.equal(matchesAny(['**/*.tsx'], 'a.tsx'), true)
    assert.equal(matchesAny(['**/*.tsx'], 'a/b/c.tsx'), true)
    assert.equal(matchesAny(['**/*.tsx'], 'a/b/c.ts'), false)
  })

  it('« * » ne franchit pas un séparateur', () => {
    assert.equal(matchesAny(['core/state/*.ts'], 'core/state/store.ts'), true)
    assert.equal(matchesAny(['core/state/*.ts'], 'core/state/deep/store.ts'), false)
  })

  it('le point est littéral', () => {
    assert.equal(matchesAny(['a.ts'], 'axts'), false)
  })

  it('« **/*-facade.ts » reconnaît le suffixe seulement', () => {
    assert.equal(matchesAny(['**/*-facade.ts'], 'x/learning-editor-facade.ts'), true)
    assert.equal(matchesAny(['**/*-facade.ts'], 'x/facade-types.ts'), false)
  })
})

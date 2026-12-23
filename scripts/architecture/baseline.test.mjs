import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { compareToBaseline, countViolations, createBaseline, shrinkBaseline } from './baseline.mjs'

/** Fabrique un écart de test. */
const error = (rule, file) => ({ rule, file, line: 1, message: 'x', severity: 'error' })

describe('référence des écarts', () => {
  it('ne compte pas les repères « info »', () => {
    const counts = countViolations([error('jsdoc', 'a.ts'), { rule: 'taille', file: 'a.ts', severity: 'info' }])
    assert.deepEqual(counts, { jsdoc: { 'a.ts': 1 } })
  })

  it('accepte un fichier à son nombre connu', () => {
    const result = compareToBaseline([error('jsdoc', 'a.ts'), error('jsdoc', 'a.ts')], { jsdoc: { 'a.ts': 2 } })
    assert.deepEqual(result.regressions, [])
  })

  it('refuse un écart de plus dans un fichier connu', () => {
    const result = compareToBaseline([error('jsdoc', 'a.ts'), error('jsdoc', 'a.ts')], { jsdoc: { 'a.ts': 1 } })
    assert.equal(result.regressions.length, 1)
    assert.equal(result.regressions[0].count, 2)
    assert.equal(result.regressions[0].allowed, 1)
  })

  it('refuse un écart dans un fichier absent de la référence', () => {
    const result = compareToBaseline([error('jsdoc', 'new.ts')], {})
    assert.equal(result.regressions.length, 1)
  })

  it('signale une baisse sans l\'imposer', () => {
    const result = compareToBaseline([], { jsdoc: { 'a.ts': 3 } })
    assert.deepEqual(result.regressions, [])
    assert.deepEqual(result.reducible, [{ rule: 'jsdoc', file: 'a.ts', count: 0, allowed: 3 }])
  })

  it('en examen de fichiers, ignore les baisses des autres fichiers', () => {
    const result = compareToBaseline([], { jsdoc: { 'a.ts': 3, 'b.ts': 1 } }, new Set(['a.ts']))
    assert.deepEqual(result.reducible.map((item) => item.file), ['a.ts'])
  })

  it('crée une référence une seule fois', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'baseline-')), 'b.json')
    createBaseline(path, [error('jsdoc', 'a.ts')])
    assert.throws(() => createBaseline(path, [error('jsdoc', 'a.ts')]), /ne peut que diminuer/)
  })

  it('réduit sans jamais augmenter ni ajouter', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'baseline-')), 'b.json')
    writeFileSync(path, JSON.stringify({ jsdoc: { 'a.ts': 3, 'b.ts': 1 } }))
    shrinkBaseline(path, [error('jsdoc', 'a.ts'), error('jsdoc', 'new.ts'), error('jsdoc', 'new.ts')])
    assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), { jsdoc: { 'a.ts': 1 } })
  })
})

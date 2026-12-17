import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { violationsOf } from './test-package.mjs'

/** Propriétaires et interdits utilisés par les tests de frontières. */
const FRONTIERES = {
  owner: (path) => {
    const [root, mod] = path.split('/')
    if (root === 'core' || root === 'resources') return root
    return root === 'mods' ? `mod:${mod}` : null
  },
  forbidden: (source, target) => target.startsWith('mod:') && (source === 'core' || source === 'resources' || source !== target),
}

describe('règle frontieres', () => {
  it('relève un import direct du noyau vers un mod', () => {
    const result = violationsOf({
      'core/entry.ts': "import { target } from '../mods/learning/target'\nexport const x = target",
      'mods/learning/target.ts': 'export const target = 1',
    }, 'frontieres', FRONTIERES)
    assert.equal(result.length, 1)
    assert.equal(result[0].file, 'core/entry.ts')
    assert.match(result[0].message, /core ne doit pas dépendre de mod:learning/)
  })

  it('relève un ré-export d\'une ressource vers un mod', () => {
    const result = violationsOf({
      'resources/public.ts': "export * from '../mods/quiz-hunt/target'",
      'mods/quiz-hunt/target.ts': 'export const target = 1',
    }, 'frontieres', FRONTIERES)
    assert.equal(result.length, 1)
    assert.equal(result[0].file, 'resources/public.ts')
  })

  it('relève un ré-export de type entre deux mods, et le dit', () => {
    const result = violationsOf({
      'mods/learning/public.ts': "export type { Contract } from '../quiz-hunt/contract'",
      'mods/quiz-hunt/contract.ts': 'export type Contract = string',
    }, 'frontieres', FRONTIERES)
    assert.equal(result.length, 1)
    assert.match(result[0].message, /type seulement/)
  })

  it('relève le chemin complet quand il passe par une ressource', () => {
    const result = violationsOf({
      'core/entry.ts': "import { bridge } from '../resources/bridge'\nexport const x = bridge",
      'resources/bridge.ts': "import { target } from '../mods/learning/target'\nexport const bridge = target",
      'mods/learning/target.ts': 'export const target = 1',
    }, 'frontieres', FRONTIERES)
    assert.equal(result.length, 2, 'le chemin du noyau, et l\'import direct de la ressource vers le mod')
    const fromCore = result.find((item) => item.file === 'core/entry.ts')
    assert.match(fromCore.message, /core\/entry\.ts:1 .*resources\/bridge\.ts/s)
    assert.match(fromCore.message, /resources\/bridge\.ts:1 .*mods\/learning\/target\.ts/s)
    assert.ok(result.some((item) => item.file === 'resources/bridge.ts'))
  })

  it('accepte un mod qui dépend du noyau et de lui-même', () => {
    const result = violationsOf({
      'core/base.ts': 'export const base = 1',
      'mods/learning/a.ts': "import { base } from '../../core/base'\nimport { b } from './b'\nexport const a = base + b",
      'mods/learning/b.ts': 'export const b = 2',
    }, 'frontieres', FRONTIERES)
    assert.deepEqual(result, [])
  })

  it('relève un import relatif qui ne résout pas', () => {
    const result = violationsOf({ 'core/a.ts': "import { x } from './absent'\nexport const y = x" }, 'frontieres', FRONTIERES)
    assert.equal(result.length, 1)
    assert.match(result[0].message, /non résolu/)
  })
})

/** Options des tests de composants. */
const COMPOSANT = {
  components: ['**/*.tsx'],
  allowedImports: ['**/*.tsx', '**/*-facade.ts', '**/*-types.ts', 'state/*.ts'],
  allowedClasses: ['Store', 'Emitter'],
}

describe('règle composant-rendu', () => {
  it('accepte façade, composant, types et Store', () => {
    const result = violationsOf({
      'view.tsx': [
        "import { editorFacade } from './editor-facade'",
        "import type { Row } from './service'",
        "import { Child } from './child'",
        "import { Store } from './state/store'",
        "export const view = () => { const s = new Store({}); const m = new Map(); return [editorFacade, Child, s, m] as unknown as Row }",
      ].join('\n'),
      'editor-facade.ts': 'export const editorFacade = 1',
      'service.ts': 'export type Row = string',
      'child.tsx': 'export const Child = 1',
      'state/store.ts': 'export class Store { constructor(_: object) {} }',
    }, 'composant-rendu', COMPOSANT)
    assert.deepEqual(result, [])
  })

  it('relève l\'import d\'un module métier', () => {
    const result = violationsOf({
      'view.tsx': "import { compute } from './service'\nexport const view = () => compute()",
      'service.ts': 'export const compute = () => 1',
    }, 'composant-rendu', COMPOSANT)
    assert.equal(result.length, 1)
    assert.match(result[0].message, /service\.ts/)
  })

  it('relève la création d\'une classe importée du paquet', () => {
    const result = violationsOf({
      'view.tsx': "import { Service } from './state/service'\nexport const view = () => new Service()",
      'state/service.ts': 'export class Service {}',
    }, 'composant-rendu', COMPOSANT)
    assert.equal(result.length, 1)
    assert.match(result[0].message, /new Service\(\)/)
  })

  it('relève la création d\'une classe déclarée dans le composant', () => {
    const result = violationsOf({ 'view.tsx': 'class Local {}\nexport const view = () => new Local()' }, 'composant-rendu', COMPOSANT)
    assert.equal(result.length, 1)
  })

  it('ne contrôle pas un fichier qui n\'est pas un composant', () => {
    const result = violationsOf({
      'plain.ts': "import { Service } from './service'\nexport const x = new Service()",
      'service.ts': 'export class Service {}',
    }, 'composant-rendu', COMPOSANT)
    assert.deepEqual(result, [])
  })
})

describe('règle composant-sans-let', () => {
  const options = { components: ['**/*.tsx'] }

  it('relève chaque variable modifiable d\'un composant', () => {
    const result = violationsOf({ 'view.tsx': 'export function view() { let open = false; let a = 1, b = 2; return [open, a, b] }' }, 'composant-sans-let', options)
    assert.equal(result.length, 3)
  })

  it('accepte const et l\'en-tête de boucle', () => {
    const result = violationsOf({ 'view.tsx': 'export function view() { const rows = [1]; for (let i = 0; i < rows.length; i += 1) rows[i]; return rows }' }, 'composant-sans-let', options)
    assert.deepEqual(result, [])
  })

  it('ne contrôle pas un fichier qui n\'est pas un composant', () => {
    const result = violationsOf({ 'service.ts': 'export function run() { let n = 0; n += 1; return n }' }, 'composant-sans-let', options)
    assert.deepEqual(result, [])
  })
})

describe('règle etat-hors-fermeture', () => {
  it('relève un compteur tenu par une fermeture', () => {
    const result = violationsOf({
      'counter.ts': 'export function make() { let count = 0; return { inc() { count += 1 }, get() { return count } } }',
    }, 'etat-hors-fermeture')
    assert.equal(result.length, 1)
    assert.match(result[0].message, /let count/)
  })

  it('relève une minuterie tenue pour un écouteur', () => {
    const result = violationsOf({
      'timer.ts': [
        'export function watch(button: { addEventListener(e: string, f: () => void): void }) {',
        '  let timer: ReturnType<typeof setTimeout> | undefined',
        '  timer = setTimeout(() => {}, 10)',
        "  button.addEventListener('click', () => clearTimeout(timer))",
        '}',
      ].join('\n'),
    }, 'etat-hors-fermeture')
    assert.equal(result.length, 1)
  })

  it('relève un état de module modifié par une fonction', () => {
    const result = violationsOf({
      'cache.ts': 'let cache: number | null = null\nexport function get() { cache = cache ?? 1; return cache }',
    }, 'etat-hors-fermeture')
    assert.equal(result.length, 1)
  })

  it('accepte un cumul dans un rappel d\'itération synchrone', () => {
    const result = violationsOf({
      'sum.ts': 'export function sum(values: number[]) { let total = 0; values.forEach((v) => { total += v }); return total }',
    }, 'etat-hors-fermeture')
    assert.deepEqual(result, [])
  })

  it('accepte la fonction de résolution gardée par l\'exécuteur d\'une promesse', () => {
    const result = violationsOf({
      'deferred.ts': 'export function defer() { let done!: () => void; const p = new Promise<void>((resolve) => { done = resolve }); return [p, done] }',
    }, 'etat-hors-fermeture')
    assert.deepEqual(result, [])
  })

  it('relève un état tenu par les rappels d\'une promesse qui survivent', () => {
    const result = violationsOf({
      'waiting.ts': [
        'export function wait(subscribe: (f: () => void) => void) {',
        '  return new Promise<void>((resolve) => {',
        '    let settled = false',
        '    subscribe(() => { if (settled) return; settled = true; resolve() })',
        '  })',
        '}',
      ].join('\n'),
    }, 'etat-hors-fermeture')
    assert.equal(result.length, 1)
  })

  it('accepte une variable jamais réaffectée', () => {
    const result = violationsOf({ 'once.ts': 'export function make() { let x = 1; return () => x }' }, 'etat-hors-fermeture')
    assert.deepEqual(result, [])
  })

  it('accepte une fonction qui redéclare le nom', () => {
    const result = violationsOf({
      'shadow.ts': 'export function make() { let n = 0; n += 1; const g = (n: number) => n + 1; return [n, g] }',
    }, 'etat-hors-fermeture')
    assert.deepEqual(result, [])
  })

  it('ne confond pas la variable avec un nom de propriété', () => {
    const result = violationsOf({
      'prop.ts': 'export function make() { let value = 0; value += 1; const o = { value: 3 }; return () => o.value + value * 0 }',
    }, 'etat-hors-fermeture')
    assert.equal(result.length, 1)
    const clean = violationsOf({
      'prop.ts': 'export function make() { let value = 0; value += 1; const o = { value: 3 }; return () => o.value }',
    }, 'etat-hors-fermeture')
    assert.deepEqual(clean, [])
  })
})

describe('règle jsdoc', () => {
  it('relève une classe et ses membres sans commentaire', () => {
    const result = violationsOf({
      'a.ts': 'export class Holder {\n  value = 1\n  constructor() {}\n  run() {}\n  get size() { return 1 }\n}',
    }, 'jsdoc')
    assert.equal(result.length, 5)
  })

  it('accepte une classe entièrement commentée', () => {
    const result = violationsOf({
      'a.ts': [
        '/** Tient une valeur. */',
        'export class Holder {',
        '  /** La valeur. */',
        '  value = 1',
        '  /** Crée le porteur. */',
        '  constructor() {}',
        '  /** Lance. */',
        '  run() {}',
        '}',
      ].join('\n'),
    }, 'jsdoc')
    assert.deepEqual(result, [])
  })

  it('ne relève ni une surcharge sans corps ni le mutateur d\'un accesseur commenté', () => {
    const result = violationsOf({
      'a.ts': [
        '/** Porteur. */',
        'export class Holder {',
        '  /** Lit. */',
        '  read(a: string): string',
        '  read(a: number): string',
        '  read(a: string | number): string { return String(a) }',
        '  /** La taille. */',
        '  get size() { return 1 }',
        '  set size(_: number) {}',
        '}',
      ].join('\n'),
    }, 'jsdoc')
    assert.equal(result.length, 1)
    assert.match(result[0].message, /read/)
  })

  it('relève une fonction exportée sans commentaire, pas une fonction locale', () => {
    const result = violationsOf({
      'a.ts': 'export function open() {}\nfunction local() {}\nexport const arrow = () => 1\n/** Documentée. */\nexport const ok = () => 2',
    }, 'jsdoc')
    assert.deepEqual(result.map((item) => item.message.split(' ')[2]), ['open', 'arrow'])
  })

  it('refuse un commentaire vide', () => {
    const result = violationsOf({ 'a.ts': '/** */\nexport function open() {}' }, 'jsdoc')
    assert.equal(result.length, 1)
  })
})

describe('règle taille', () => {
  it('signale au-delà du seuil, sans échec', () => {
    const result = violationsOf({ 'a.ts': 'const a = 1\nconst b = 2\nconst c = 3\nconst d = 4\n' }, 'taille', { threshold: 3 })
    assert.equal(result.length, 1)
    assert.equal(result[0].severity, 'info')
  })

  it('ne signale rien en dessous du seuil', () => {
    assert.deepEqual(violationsOf({ 'a.ts': 'const a = 1\n' }, 'taille', { threshold: 3 }), [])
  })
})

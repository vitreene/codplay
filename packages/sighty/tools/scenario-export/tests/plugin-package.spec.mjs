import { spawn } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { afterEach, describe, expect, it } from 'vitest'

const packageRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const cliFile = path.join(packageRoot, 'tools/scenario-export/cli.mjs')
const temporaryDirectories = []

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

describe('Sighty standalone plugin package', () => {
  it('loads a helper-created plugin scene with its engine provider and routes an inbound message', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'sighty-plugin-package-'))
    temporaryDirectories.push(directory)
    const scenarioFile = path.join(directory, 'scenario.mjs')
    const engineConfigFile = path.join(directory, 'engine.mjs')
    const destination = path.join(directory, 'published', 'course')
    const pluginSceneModule = pathToFileURL(path.join(packageRoot, 'src/plugins/plugin-scene.ts')).href
    const pluginDefinitionModule = pathToFileURL(path.join(packageRoot, 'src/plugins/plugin-definition.ts')).href
    const pluginComponentsModule = pathToFileURL(path.join(packageRoot, 'src/plugins/plugin-components.ts')).href

    await writeFile(scenarioFile, [
      `import { createPluginScene } from ${JSON.stringify(pluginSceneModule)}`,
      "import { sendPluginMessage } from './scenario-functions.mjs'",
      "export * as scenarioFunctions from './scenario-functions.mjs'",
      'export const scenario = {',
      "  format: 'sighty',",
      '  version: 2,',
      "  id: 'standalone-plugin-course',",
      '  views: [{',
      "    id: 'layout-view',",
      '    actions: {',
      "      'plugin:send': { action: sendPluginMessage },",
      '    },',
      '    view: { scene: \'layout\', slots: { main: [{ id: \'menu-view\', view: { scene: \'menu\' } }] } },',
      '  }],',
      '  scenes: {',
      "    layout: { id: 'plugin-layout', stories: { main: { id: 'main', persos: [",
      "      { id: 'plugin-layout-frame', type: 'layout', initial: { move: '@root', markup: '<main id=\"package-runtime-root\"><aside id=\"package-menu-region\" data-part=\"package:menu\"></aside></main>' } },",
      "      { id: 'plugin-menu-slot', name: 'main', type: 'slot', initial: { move: { target: 'package:menu' } } },",
      '    ] } } },',
      "    menu: createPluginScene({ sceneId: 'package-menu', type: 'package-plugin', initial: { label: 'menu' } }),",
      '  },',
      '}',
      '',
    ].join('\n'))
    await writeFile(path.join(directory, 'scenario-functions.mjs'), [
      'export const sendPluginMessage = async ({ send }) => send(\'menu\', {',
      "  name: 'plugin:receive',",
      "  data: { text: 'loaded from standalone package' },",
      "}, { scope: 'story', storyId: 'ignored' })",
      '',
    ].join('\n'))

    await writeFile(engineConfigFile, [
      "import { CodPlay } from 'codplay'",
      `import { createPluginDefinition } from ${JSON.stringify(pluginDefinitionModule)}`,
      `import { createPluginComponents } from ${JSON.stringify(pluginComponentsModule)}`,
      'const plugin = createPluginDefinition({',
      "  type: 'package-plugin',",
      "  interface: { receives: [{ name: 'plugin:receive' }], emits: [] },",
      '  createPort: (host) => ({',
      '    receive: (message) => { host.textContent = message.data.text },',
      '    onEmit: () => () => undefined,',
      '    destroy: () => undefined,',
      '  }),',
      '})',
      'export const engineCapabilities = {',
      '  ownerName: CodPlay.name,',
      '  components: { register: createPluginComponents([plugin]) },',
      '  modules: {},',
      '}',
      'export const runtimeOptions = { plugins: { register: [plugin] } }',
      '',
    ].join('\n'))

    await runExport(cliFile, directory, [
      '--scenario', scenarioFile,
      '--engine-config', engineConfigFile,
      '--standalone',
      '--export', destination,
    ])

    const verificationFile = path.join(directory, 'verify-package.mjs')
    await writeFile(verificationFile, [
      "import { createRequire } from 'node:module'",
      "import { readFile } from 'node:fs/promises'",
      "import path from 'node:path'",
      "import { fileURLToPath, pathToFileURL } from 'node:url'",
      'const require = createRequire(import.meta.url)',
      'const packageDirectory = path.resolve(process.argv[4])',
      `const { JSDOM } = require(${JSON.stringify(path.resolve(packageRoot, '../../node_modules/jsdom'))})`,
      "const { window } = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true })",
      'globalThis.window = window',
      'globalThis.document = window.document',
      'globalThis.Element = window.Element',
      'globalThis.HTMLElement = window.HTMLElement',
      'globalThis.SVGElement = window.SVGElement',
      'globalThis.Node = window.Node',
      'globalThis.Text = window.Text',
      'globalThis.Event = window.Event',
      'globalThis.CustomEvent = window.CustomEvent',
      'globalThis.MutationObserver = window.MutationObserver',
      'globalThis.getComputedStyle = window.getComputedStyle.bind(window)',
      'globalThis.requestAnimationFrame = window.requestAnimationFrame.bind(window)',
      'globalThis.cancelAnimationFrame = window.cancelAnimationFrame.bind(window)',
      'globalThis.addEventListener = window.addEventListener.bind(window)',
      'globalThis.removeEventListener = window.removeEventListener.bind(window)',
      'globalThis.fetch = async (input) => {',
      '  const url = new URL(typeof input === \'string\' ? input : input instanceof URL ? input.href : input.url)',
      '  const filePath = fileURLToPath(url)',
      '  if (!filePath.startsWith(`${packageDirectory}${path.sep}`)) return new Response(\'Forbidden\', { status: 403 })',
      '  try { return new Response(await readFile(filePath), { status: 200 }) }',
      '  catch { return new Response(\'Not found\', { status: 404 }) }',
      '}',
      "const { loadSightyPackage } = await import(pathToFileURL(process.argv[2]).href)",
      "const root = document.body.appendChild(document.createElement('div'))",
      'const course = await loadSightyPackage({ root, packagePath: process.argv[3] })',
      'const instancesBeforeInitialize = course.runtime.getInstance(\'menu\') === undefined',
      'await course.runtime.initialize()',
      "const host = root.querySelector('#package-menu-region [data-sighty-plugin-host]')",
      'if (host === null) throw new Error(\'The exported plugin host was not mounted.\')',
      "await course.runtime.dispatch({ name: 'plugin:send' })",
      'const hostText = host.textContent',
      'course.destroy()',
      'window.close()',
      'process.stdout.write(JSON.stringify({ instancesBeforeInitialize, hostText }))',
      '',
    ].join('\n'))
    const verification = JSON.parse(await runNodeFile(verificationFile, [
      path.join(destination, 'loader.mjs'),
      pathToFileURL(`${destination}${path.sep}`).href,
      destination,
    ], directory))
    expect(verification).toEqual({
      instancesBeforeInitialize: true,
      hostText: 'loaded from standalone package',
    })
    expect(JSON.parse(await readFile(path.join(destination, 'export-manifest.json'), 'utf8')).scenes.menu)
      .toBe('scenes/scene-1/')
  }, 180_000)
})

/** Runs the real Sighty CLI as a separate Node process. */
async function runExport(cliPath, workingDirectory, args) {
  return await new Promise((resolve, reject) => {
    const processHandle = spawn(process.execPath, [cliPath, ...args], { cwd: workingDirectory })
    let output = ''
    processHandle.stdout.setEncoding('utf8').on('data', (chunk) => { output += chunk })
    processHandle.stderr.setEncoding('utf8').on('data', (chunk) => { output += chunk })
    processHandle.once('error', reject)
    processHandle.once('close', (exitCode) => {
      if (exitCode === 0) {
        resolve(output)
        return
      }
      reject(new Error(`Sighty export failed with exit code ${exitCode}:\n${output}`))
    })
  })
}
/** Runs a Node verification script and returns its standard output. */
async function runNodeFile(scriptPath, args, workingDirectory) {
  return await new Promise((resolve, reject) => {
    const processHandle = spawn(process.execPath, [scriptPath, ...args], { cwd: workingDirectory })
    let stdout = ''
    let stderr = ''
    processHandle.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk })
    processHandle.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk })
    processHandle.once('error', reject)
    processHandle.once('close', (exitCode) => {
      if (exitCode === 0) {
        resolve(stdout)
        return
      }
      reject(new Error(`Package verification failed with exit code ${exitCode}:\n${stderr}${stdout}`))
    })
  })
}

import { readFile, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT_DIRECTORY = dirname(fileURLToPath(import.meta.url))
const PACKAGE_DIRECTORY = resolve(SCRIPT_DIRECTORY, '..')
const CSS_FILE = resolve(PACKAGE_DIRECTORY, 'src/resources/bdcs/statistical-graph/reading/statistical-graph-player.css')
const OUTPUT_FILE = resolve(PACKAGE_DIRECTORY, 'src/resources/bdcs/statistical-graph/reading/statistical-graph-player-css.generated.ts')

/** Generates the TypeScript stylesheet value from the canonical Graph CSS file. */
async function generateStatisticalGraphPlayerCss() {
  const css = await readFile(CSS_FILE, 'utf8')
  const source = [
    '// Generated from statistical-graph-player.css; do not edit.',
    `export const STATISTICAL_GRAPH_PLAYER_CSS = ${JSON.stringify(css)}`,
    '',
  ].join('\n')
  await writeFile(OUTPUT_FILE, source)
}

await generateStatisticalGraphPlayerCss()

import { build } from 'esbuild'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

/**
 * Banc de mesure du coût d'un geste sur le document de 1500 pages (30 chapitres de 50 pages).
 *
 *   node scripts/bench-gesture.mjs [chapitres pagesParChapitre motsParSection]
 *
 * Le banc s'exécute sous Node : un navigateur est plus lent. Il compile `gesture-bench.ts` avec esbuild dans un
 * dossier temporaire, puis exécute les mesures.
 */
const PACKAGE_DIRECTORY = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const [chapters, pagesPerChapter, wordsPerSection] = process.argv.slice(2).map(Number)
const outputDirectory = await mkdtemp(join(tmpdir(), 'elce-bench-'))
const outputFile = join(outputDirectory, 'gesture-bench.mjs')
try {
  await build({
    entryPoints: [resolve(PACKAGE_DIRECTORY, 'src/mods/learning/bench/gesture-bench.ts')],
    outfile: outputFile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    logLevel: 'error',
  })
  const { measureGestures, printMeasures } = await import(pathToFileURL(outputFile).href)
  printMeasures(chapters === undefined ? measureGestures() : measureGestures({ chapters, pagesPerChapter, wordsPerSection }))
} finally {
  await rm(outputDirectory, { recursive: true, force: true })
}

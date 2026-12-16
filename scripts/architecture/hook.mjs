import { readFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * Déclenchement automatique du contrôle d'architecture par Claude Code.
 *
 * Branché sur l'événement `PostToolUse` des outils d'écriture de fichiers, il
 * reçoit sur l'entrée standard la description de l'appel, en JSON, dont le
 * chemin du fichier écrit. Pour un fichier `.ts` ou `.tsx` d'un paquet
 * configuré, il lance le contrôle sur ce fichier seul. En cas d'écart, il
 * écrit le détail sur la sortie d'erreur et sort avec le code 2, ce qui renvoie
 * le message à Claude Code sans interrompre le travail.
 */

/** Lit tout l'entrée standard. */
function readInput() {
  try {
    return JSON.parse(readFileSync(0, 'utf8'))
  } catch {
    return {}
  }
}

const filePath = readInput().tool_input?.file_path
if (typeof filePath === 'string' && /\.tsx?$/.test(filePath) && !/\.(test|spec)\./.test(filePath)) {
  const cli = join(dirname(fileURLToPath(import.meta.url)), 'cli.mjs')
  const result = spawnSync(process.execPath, [cli, '--file', filePath], { encoding: 'utf8' })
  if (result.status === 1) {
    process.stderr.write(`Contrôle d'architecture — écarts nouveaux dans ${filePath} :\n${result.stderr}`)
    process.exitCode = 2
  }
}

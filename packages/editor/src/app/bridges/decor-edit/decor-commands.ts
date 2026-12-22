import type { DecorPatch } from '../../../decor-editor/types'
import { createId } from '../../commands/ids'
import type { Content, EditorScene, KeyframeChannel } from '../../commands/types'
import { patchToDecorArgs } from '../../../decor-editor/patch-to-decor-args'
import type { Command } from '../../controller/types'
import { mergePatch } from '../../../decor-editor/merge'
import { hasExplicitPlacementGeometry, missingZoneFillStyle } from '../../commands/offset-placement'
import type { Target } from './decor-target'

/** What writing a decor patch at a target produces: the commands, the keyframe they create (if any), and the time it takes effect. */
export type DecorWrite = Readonly<{ commands: Command[]; createdKeyframeId: string | null; timeMs: number }>

/** Document commands that write one Decor edit; the copy-on-write rule belongs to `setItemDecor`. */

/** Écart routé vers `assignContent` (`text`/`textAutoSize`/`mediaFit`) — fusionné sur le `Content` existant, jamais un remplacement partiel (`assignContent` remplace tout l'objet) ni une clé absente écrite à `undefined` (la persistance JSON la refuse). */
export function patchToContentArgs(patch: DecorPatch, existing: Content | undefined, itemType: Target['itemType']): Omit<Content, 'id'> | null {
  if (patch.text === undefined && patch.textAutoSize === undefined && patch.mediaFit === undefined) return null
  const { id, ...existingFields } = existing ?? {}
  return {
    ...existingFields,
    type: itemType === 'capsule' ? 'text' : itemType,
    ...(patch.text === undefined ? {} : { text: patch.text }),
    ...(patch.textAutoSize === undefined ? {} : { textAutoSize: patch.textAutoSize }),
    ...(patch.mediaFit === undefined ? {} : { mediaFit: patch.mediaFit }),
  }
}

/**
 * Commandes d'écriture pour `patch` sur `target` — le copy-on-write appartient à `setItemDecor`. Commun à
 * `onDecorChange` (édition continue via dedit — palette, CSS libre, presets) et au commit d'une
 * `DecorLiveSession` (fin de geste CS-family — `specs/decor-style-interpolation-spec.md` — fin de geste) : un seul endroit qui sait construire ces commandes, plus deux copies qui auraient pu diverger.
 */
/**
 * The single way a Decor edit creates a keyframe: new ids, its own new decor, and — on an inherited
 * bound — the link to that bound (B-4). The caller adds the commands that fill the decor.
 */
export function keyframeCreationAt(args: Readonly<{
  itemId: string
  timeMs: number
  channel: KeyframeChannel
  bound?: 'intro' | 'outro'
}>): { keyframeId: string; decorId: string; command: Command } {
  const keyframeId = createId('kf')
  const decorId = createId('decor')
  return {
    keyframeId,
    decorId,
    command: {
      name: 'createNamedKeyframe',
      args: {
        itemId: args.itemId,
        keyframeId,
        timeMs: args.timeMs,
        decorId,
        channel: args.channel,
        ...(args.bound === undefined ? {} : { autoBound: args.bound }),
      },
    },
  }
}

export function buildDecorCommands(scene: EditorScene, target: Target, patch: DecorPatch): Command[] {
  const commands: Command[] = []
  // `setItemDecor` owns the copy-on-write rule: the edit never reaches another reference.
  const decorArgs = patchToDecorArgs(patch)
  if (decorArgs) {
    commands.push({ name: 'setItemDecor', args: {
      itemId: target.itemId, keyframeId: target.keyframeId, patch: decorArgs, forkDecorId: createId('decor'),
    } })
  }

  const existingContent = target.contentId ? scene.contents[target.contentId] : undefined
  const contentArgs = patchToContentArgs(patch, existingContent, target.itemType)
  if (contentArgs) commands.push({ name: 'assignContent', args: { itemId: target.itemId, content: contentArgs } })

  return commands
}

/** Adds missing zone-fill CSS to the same Decor patch that owns the placement change (zone or cell). */
export function materializeZoneFillStyle(base: DecorPatch, patch: DecorPatch): DecorPatch {
  const effective = mergePatch(base, patch)
  if ((effective.zoneId == null && effective.cell == null) || hasExplicitPlacementGeometry(effective.offset)) return patch
  const additions = missingZoneFillStyle(effective.style, effective.custom)
  return Object.keys(additions).length === 0 ? patch : mergePatch(patch, { style: additions })
}

import type { DecorPatch } from '../../../decor-editor/types'
import { createId } from '../../commands/ids'
import type { Content, Decor, EditorScene, KeyframeChannel, OffsetData } from '../../commands/types'
import type { Command } from '../../controller/types'
import { mergePatch } from '../../../decor-editor/merge'
import { hasExplicitPlacementGeometry, missingZoneFillStyle } from '../../commands/offset-placement'
import type { Target } from './decor-target'

/** Document commands that write one Decor edit; the copy-on-write rule belongs to `setItemDecor`. */

/** Écarts routés vers `setDecor` (`style`/`classes`/`offset`/`custom`/`zoneId`) — présents seulement si modifiés. */
export function patchToDecorArgs(patch: DecorPatch): Partial<Omit<Decor, 'id'>> | null {
  const args: Partial<Omit<Decor, 'id'>> = {}
  let touched = false
  // A group present with `undefined` is a group the author returned to inheritance: its last property
  // went (the patch prunes the emptied group), and the Decor must lose the whole group.
  const wrote = (key: keyof DecorPatch): boolean => Object.hasOwn(patch, key)
  if (wrote('style')) { args.style = patch.style; touched = true }
  if (wrote('classes')) { args.classes = patch.classes as unknown as Decor['classes']; touched = true }
  if (wrote('offset')) { args.offset = patch.offset as unknown as OffsetData; touched = true }
  if (wrote('custom')) { args.custom = patch.custom; touched = true }
  if (wrote('path')) { args.path = patch.path; touched = true }
  if (wrote('zoneId')) { args.zoneId = patch.zoneId; touched = true }
  if (wrote('cell')) { args.cell = patch.cell; touched = true }
  // `mediaFit` belongs to the content (`patchToContentArgs`), never to a decor.
  const knownProperties = new Set(['style', 'classes', 'offset', 'custom', 'path', 'orientToPath', 'zoneId', 'cell', 'mediaFit'])
  const argsRecord = args as Record<string, unknown>
  for (const [property, value] of Object.entries(patch)) {
    if (knownProperties.has(property)) continue
    argsRecord[property] = value
    touched = true
  }
  return touched ? args : null
}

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

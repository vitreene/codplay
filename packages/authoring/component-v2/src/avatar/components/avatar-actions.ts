/**
 * The vocabulary of the Avatar actions, and the reading of the occurrences a
 * perso received. An author picks the behaviour by the name of the action and
 * gives its values in the action data.
 */
import type { ComponentActionOccurrence } from 'codplay'
import type { AvatarOccurrenceKey } from '../controller/contribution'

/** Action name prefixes of the feature persos. */
export const AVATAR_ACTION_PREFIX = {
  mood: 'avatar:mood:',
  expression: 'avatar:expression:',
  gesture: 'avatar:gesture:',
  hands: 'avatar:hands:',
  reach: 'avatar:reach:',
  motion: 'avatar:motion:',
  gaze: 'avatar:gaze:',
} as const

/** The name of the action that carries one viseme. */
export const AVATAR_VISEME_ACTION = 'avatar:viseme'

/** The last part of the name that releases what the prefix started. */
export const AVATAR_RELEASE = 'release'

/** The names of the canonical visemes (Oculus), as the morphs `viseme_<name>` of the model. */
export const AVATAR_VISEMES: readonly string[] = ['PP', 'FF', 'TH', 'DD', 'kk', 'CH', 'SS', 'nn', 'RR', 'aa', 'E', 'I', 'O', 'U', 'sil']

/** A part of an occurrence: its action name without the prefix. */
export type NamedOccurrence = Readonly<{ occurrence: ComponentActionOccurrence; name: string }>

/** The occurrences whose action name starts with `prefix`, oldest first, with the rest of the name. */
export function occurrencesOf(
  actions: readonly ComponentActionOccurrence[] | undefined,
  prefix: string,
): NamedOccurrence[] {
  return (actions ?? [])
    .filter((occurrence) => occurrence.name.startsWith(prefix))
    .map((occurrence) => ({ occurrence, name: occurrence.name.slice(prefix.length) }))
    .sort((a, b) => a.occurrence.startAt - b.occurrence.startAt)
}

/** The identity of one occurrence: the same declaration at the same time and journal position. */
export function occurrenceKey(occurrence: ComponentActionOccurrence): AvatarOccurrenceKey {
  return `${occurrence.startAt}:${occurrence.eventSeq ?? ''}:${occurrence.declarationPath?.join('.') ?? ''}`
}

/** A finite number from action data, or `undefined`. */
export function finite(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

/** The time of the first release after `at`, among the sorted release times. */
export function releaseAfter(releases: readonly number[], at: number): number | undefined {
  return releases.find((time) => time > at)
}

import type { ComponentUpdateInput } from 'codplay'
import type { ExpressionOccurrence } from '../controller/contribution'
import { AvatarFeatureComponent } from './avatar-feature-component'
import { AVATAR_ACTION_PREFIX, AVATAR_RELEASE, finite, occurrenceKey, occurrencesOf, releaseAfter } from './avatar-actions'
import type { AvatarExpressionInitial } from './avatar-types'

/** Plays the expressions of the face and the head: a nod, a shrug, a frown. */
export class AvatarExpressionComponent extends AvatarFeatureComponent<AvatarExpressionInitial> {
  static readonly declaredServices = [] as const

  /** One occurrence per `avatar:expression:<name>`, ended by the next `avatar:expression:release`. */
  protected contribution(input: ComponentUpdateInput<AvatarExpressionInitial>): { expressions: readonly ExpressionOccurrence[] } {
    const named = occurrencesOf(input.activeActions, AVATAR_ACTION_PREFIX.expression)
    const releases = named.filter(({ name }) => name === AVATAR_RELEASE).map(({ occurrence }) => occurrence.startAt)
    const first: ExpressionOccurrence[] = typeof input.state.expression === 'string'
      ? [{ at: 0, key: 'initial', name: input.state.expression, ...ended(releases, 0) }]
      : []
    const played = named.filter(({ name }) => name !== AVATAR_RELEASE).map(({ occurrence, name }) => {
      const durationMs = finite(occurrence.action.durationMs)
      return {
        at: occurrence.startAt,
        key: occurrenceKey(occurrence),
        name,
        ...(durationMs === undefined ? {} : { durationMs }),
        ...ended(releases, occurrence.startAt),
      }
    })
    return { expressions: [...first, ...played] }
  }
}

/** The release time of an occurrence that starts at `at`, if one comes after it. */
function ended(releases: readonly number[], at: number): { released?: number } {
  const released = releaseAfter(releases, at)
  return released === undefined ? {} : { released }
}

import {
  DEFAULT_AUTO_CAPSULE_CONFIG,
  DEFAULT_AUTO_CAPSULE_EVENT_DEFINITIONS,
  GRID_MODE,
  resolveAutoCapsuleDefaults,
} from '@codplay/capsule-automation'
import type { CapsuleDef, CapsuleKind } from '../app/commands/types'
import { FIXED_CHILD_DURATION_DEFAULT_MS } from '../app/config/capsule-defaults'
import { layoutCapsuleType, timingCapsuleType } from './capsule-kinds'

/**
 * Time rules of the capsule kinds, read from Capsule Automation: what an author may set for each,
 * and the settings each choice writes. The Capsule tab only renders them.
 */

type Distribution = CapsuleDef['distribution']

export type CapsuleTimingRules = Readonly<{
  /** Ways of dividing the time; a single-cell capsule only shows its children one after the other. */
  modes: readonly Distribution['mode'][]
  defaultTransitionIn: string | null
  /** Null for a kind that generates no exit: it has no default exit transition to choose. */
  defaultTransitionOut: string | null
}>

/** Named transitions of the Capsule Automation catalog. */
export const CAPSULE_TRANSITIONS: readonly string[] = Object.keys(DEFAULT_AUTO_CAPSULE_EVENT_DEFINITIONS)

/** Time settings an author may choose for one capsule kind. */
export function capsuleTimingRules(kind: CapsuleKind): CapsuleTimingRules {
  const singleCell = DEFAULT_AUTO_CAPSULE_CONFIG.types[layoutCapsuleType(kind)].gridMode === GRID_MODE.forced
  const defaults = resolveAutoCapsuleDefaults(timingCapsuleType(kind))
  return {
    modes: singleCell ? ['sequential'] : ['sequential', 'stagger'],
    defaultTransitionIn: defaults.introTransitionRef,
    defaultTransitionOut: defaults.generateDefaultOutro ? defaults.outroTransitionRef : null,
  }
}

/** Settings written by a change of kind: a distribution the new kind does not allow is replaced. */
export function capsuleKindPatch(capsule: CapsuleDef, kind: CapsuleKind): Partial<CapsuleDef> {
  const { modes } = capsuleTimingRules(kind)
  return modes.includes(capsule.distribution.mode) ? { kind } : { kind, distribution: distributionOfMode(modes[0]!) }
}

/** Initial settings of one way of dividing the time. */
export function distributionOfMode(mode: Distribution['mode']): Distribution {
  return mode === 'sequential' ? { mode } : { mode, staggerInMs: 0, staggerOutMs: 0 }
}

/** Sequential settings with equal shares, or with the first value of a fixed duration. */
export function sequentialDistribution(fixedDuration: boolean): Distribution {
  return fixedDuration ? { mode: 'sequential', childDurationMs: FIXED_CHILD_DURATION_DEFAULT_MS } : { mode: 'sequential' }
}

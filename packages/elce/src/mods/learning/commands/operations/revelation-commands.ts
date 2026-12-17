import { CAROUSEL_TRANSITION_OPTIONS } from '../../../../resources/revelation/revelation-config'
import type { RevelationTransitionRef } from '../../../../resources/revelation/revelation-types'
import { fail } from './command-helpers'

/** Confirms a configured Capsule Automation transition reference. */
export function assertTransitionReference(reference: RevelationTransitionRef): void {
  switch (CAROUSEL_TRANSITION_OPTIONS.some((option) => option.value === reference)) {
    case true:
      return
    case false:
      fail(`Référence de transition inconnue : ${reference}`)
  }
}

/** Accepts an inherited transition or validates an explicit override. */
export function assertTransitionOverride(reference: RevelationTransitionRef | null): void {
  switch (reference) {
    case null:
      return
    default:
      assertTransitionReference(reference)
  }
}

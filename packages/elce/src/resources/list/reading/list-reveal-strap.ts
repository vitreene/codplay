import type { StrapExecutionInput, StrapReturnValue } from 'codplay/runtime/player'

/** Authored story state for the reveal schedule of one live List. */
export type ListRevealConfiguration = Readonly<{
  rows: readonly Readonly<{ revealEventName: string; hideEventName: string; offsetMs: number }>[]
  pendingTimesKey: string
  entryEventName: string
  exitEventName?: string
}>

/** Schedules row reveals and repairs outstanding events when the List is re-entered. */
export function revealListRowsStrap({ strapName, event, state, context }: StrapExecutionInput): StrapReturnValue {
  const configuration = state[strapName] as ListRevealConfiguration | undefined
  if (configuration === undefined) throw new Error(`Missing reveal configuration for List strap ${strapName}.`)

  const { rows, pendingTimesKey, entryEventName, exitEventName } = configuration
  const nowMs = event.applyAtMs ?? 0
  const pendingTimes = readPendingRevealTimes(state[pendingTimesKey]).filter((timeMs) => timeMs > nowMs)

  if (event.name === entryEventName) {
    const nextPendingTimes = [...new Set([
      ...pendingTimes,
      ...rows.map((row) => nowMs + row.offsetMs).filter((timeMs) => timeMs > nowMs),
    ])].sort((left, right) => left - right)
    const corrections = pendingTimes.flatMap((timeMs) => rows.flatMap((row) => context.planned.wait(
      timeMs - nowMs,
      { event: { name: row.offsetMs <= timeMs - nowMs ? row.revealEventName : row.hideEventName } },
    )))
    const immediateEvents = rows
      .filter((row) => row.offsetMs === 0)
      .map((row) => ({ name: row.revealEventName }))
    const plannedReveals = rows.flatMap((row) => row.offsetMs === 0
      ? []
      : context.planned.wait(row.offsetMs, { event: { name: row.revealEventName } }))
    return [{ update: { [pendingTimesKey]: nextPendingTimes } }, { events: immediateEvents }, corrections, plannedReveals]
  }

  if (event.name === exitEventName && exitEventName !== undefined) {
    const corrections = pendingTimes.flatMap((timeMs) => rows.flatMap((row) => context.planned.wait(
      timeMs - nowMs,
      { event: { name: row.hideEventName } },
    )))
    return [{ update: { [pendingTimesKey]: pendingTimes } }, corrections]
  }

  return undefined
}

/** Reads outstanding reveal times from the List's logical story state. */
function readPendingRevealTimes(value: unknown): readonly number[] {
  if (!Array.isArray(value)) return []
  return value.filter((time): time is number => typeof time === 'number' && Number.isFinite(time) && time >= 0)
}

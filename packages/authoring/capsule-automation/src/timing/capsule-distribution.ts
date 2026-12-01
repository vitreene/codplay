// CapsuleDistribution — computes the slots of a capsule's children (`specs/capsule-distribution-spec.md`
// §3–§4). Pure computation, no side effects. All times are relative to the capsule window start.

export interface ChildInput {
  trackId: string
  lockedIntroMs?: number   // locked bound — takes priority
  lockedOutroMs?: number   // locked bound — takes priority
}

export interface ChildOutput {
  trackId: string
  introMs: number
  outroMs: number
  visible: boolean         // false if the child falls outside the clip
}

export type DistributionMode = 'sequential' | 'stagger'

export interface CapsuleDistributionInput {
  clipDurationMs: number
  mode: DistributionMode
  order?: 'forward' | 'backward'
  staggerInMs?: number
  staggerOutMs?: number
  /** Sequential only: duration of every free child; equal shares of the free time when absent. */
  childDurationMs?: number
  children: ChildInput[]
}

export interface CapsuleDistributionOutput {
  minDurationMs: number
  children: ChildOutput[]
}

export class CapsuleDistribution {
  /** Computes the children's slots from one capsule distribution policy. */
  static compute(input: CapsuleDistributionInput): CapsuleDistributionOutput {
    const { mode, children } = input
    if (children.length === 0) {
      return { minDurationMs: 0, children: [] }
    }

    // min_duration = max locked outro (constraint on capsule duration)
    const minDurationMs = children.reduce((max, c) => {
      return c.lockedOutroMs !== undefined ? Math.max(max, c.lockedOutroMs) : max
    }, 0)

    if (mode === 'stagger') {
      return { minDurationMs, children: CapsuleDistribution.computeStagger(input, minDurationMs) }
    }
    if (input.order !== 'backward') return { minDurationMs, children: CapsuleDistribution.computeSequentialForward(input) }
    // Equal shares fill the whole clip from its end; fixed durations always run from its start.
    const seq = input.childDurationMs === undefined
      ? CapsuleDistribution.computeSequentialBackward(input)
      : CapsuleDistribution.computeSequentialForward({ ...input, children: [...children].reverse() }).reverse()
    return { minDurationMs, children: seq }
  }

  // Children placed left-to-right in list order. Locked intro creates a gap;
  // locked outro anchors the right boundary. Free children share remaining time, or each last the
  // fixed duration, cut at the clip end.
  private static computeSequentialForward(
    input: CapsuleDistributionInput,
  ): ChildOutput[] {
    const { clipDurationMs, childDurationMs, children } = input

    let cursor = 0
    let committedMs = 0
    let freeCount = 0

    for (const child of children) {
      const intro = child.lockedIntroMs !== undefined ? Math.max(cursor, child.lockedIntroMs) : cursor
      committedMs += intro - cursor
      if (child.lockedOutroMs !== undefined) {
        committedMs += Math.max(intro, child.lockedOutroMs) - intro
        cursor = Math.max(intro, child.lockedOutroMs)
      } else {
        freeCount++
      }
    }

    const share = freeCount > 0 ? Math.max(0, clipDurationMs - committedMs) / freeCount : 0

    cursor = 0
    const result: ChildOutput[] = []

    for (const child of children) {
      const introMs = child.lockedIntroMs !== undefined ? Math.max(cursor, child.lockedIntroMs) : cursor
      const freeOutroMs = childDurationMs === undefined
        ? introMs + share
        : Math.max(introMs, Math.min(clipDurationMs, introMs + childDurationMs))
      const outroMs = child.lockedOutroMs !== undefined ? Math.max(introMs, child.lockedOutroMs) : freeOutroMs
      cursor = outroMs
      result.push({
        trackId: child.trackId,
        introMs,
        outroMs,
        visible: introMs < clipDurationMs && outroMs > 0,
      })
    }

    return result
  }

  // Children placed right-to-left. Child at index 0 occupies the rightmost slot
  // (appears last in time). Cursor starts at clipDurationMs and moves left.
  private static computeSequentialBackward(
    input: CapsuleDistributionInput,
  ): ChildOutput[] {
    const { clipDurationMs, children } = input

    let cursor = clipDurationMs
    let committedMs = 0
    let freeCount = 0

    for (const child of children) {
      const outro = child.lockedOutroMs !== undefined ? Math.min(cursor, child.lockedOutroMs) : cursor
      committedMs += cursor - outro
      if (child.lockedIntroMs !== undefined) {
        committedMs += outro - Math.min(outro, child.lockedIntroMs)
        cursor = Math.min(outro, child.lockedIntroMs)
      } else {
        freeCount++
        cursor = outro
      }
    }

    const share = freeCount > 0 ? Math.max(0, clipDurationMs - committedMs) / freeCount : 0

    cursor = clipDurationMs
    const result: ChildOutput[] = new Array(children.length)

    for (let i = 0; i < children.length; i++) {
      const child = children[i]!
      const outroMs = child.lockedOutroMs !== undefined ? Math.min(cursor, child.lockedOutroMs) : cursor
      const introMs = child.lockedIntroMs !== undefined ? Math.min(outroMs, child.lockedIntroMs) : outroMs - share
      cursor = introMs
      result[i] = {
        trackId: child.trackId,
        introMs,
        outroMs,
        visible: introMs < clipDurationMs && outroMs > 0,
      }
    }

    return result
  }

  private static computeStagger(
    input: CapsuleDistributionInput,
    _minDurationMs: number,
  ): ChildOutput[] {
    const { clipDurationMs, children, staggerInMs = 0, staggerOutMs = 0 } = input
    const N = children.length

    return children.map((c, i) => {
      if (c.lockedIntroMs !== undefined && c.lockedOutroMs !== undefined) {
        return {
          trackId: c.trackId,
          introMs: c.lockedIntroMs,
          outroMs: c.lockedOutroMs,
          visible: c.lockedIntroMs < clipDurationMs && c.lockedOutroMs > 0,
        }
      }

      const introMs = c.lockedIntroMs ?? i * staggerInMs
      const outroMs = c.lockedOutroMs ?? clipDurationMs - (N - 1 - i) * staggerOutMs
      const visible = introMs < clipDurationMs && outroMs > 0

      return { trackId: c.trackId, introMs, outroMs, visible }
    })
  }
}

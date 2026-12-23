/**
 * The dated events inside the animation queue. TalkingHead acts on a few
 * channels of an animation when its clock crosses a keyframe (`animate`,
 * l. 2490-2620): `pose`, `gesture`, `moveto`, `handLeft` and `handRight` run
 * once, and `headMove` draws a chance once. The scan finds them in time order
 * for one entry, without ever running them twice.
 */
import type { AnimInstance } from '../anim/anim-instance'
import type { AnimTemplate, AnimValue } from '../anim/anim-template'
import type { AnimEntry } from './anim-entry'

/** Channels that fire once, when their keyframe is crossed. */
export const EVENT_CHANNELS = ['pose', 'gesture', 'moveto', 'handLeft', 'handRight', 'headMove'] as const

/** One event of an entry. */
export type EntryEvent = Readonly<{
  time: number
  channel: (typeof EVENT_CHANNELS)[number]
  value: AnimValue
  instanceIndex: number
  frame: number
}>

/** Whether a template, in any of its variants, has a channel that fires events. */
export function hasEventChannels(template: AnimTemplate): boolean {
  return Object.keys(template.vs ?? {}).some((channel) => (EVENT_CHANNELS as readonly string[]).includes(channel))
    || (template.alt ?? []).some(hasEventChannels)
    || Object.values(template.variants ?? {}).some(hasEventChannels)
}

/** Whether a keyframe value fires its channel: `headMove` only when it is a chance above zero. */
function fires(channel: EntryEvent['channel'], value: AnimValue | undefined): value is AnimValue {
  if (value === null || value === undefined) return false
  return channel !== 'headMove' || (typeof value === 'number' && value > 0)
}

/** A cursor over the events of one entry. */
export class EntryScan {
  readonly entry: AnimEntry
  private instanceIndex = 0
  private frame = 0
  private channel = 0

  constructor(entry: AnimEntry) {
    this.entry = entry
  }

  /** The next event at or before `horizon`, without taking it. */
  peek(horizon: number): EntryEvent | undefined {
    for (;;) {
      const instance = this.entry.instance(this.instanceIndex)
      if (instance === undefined || !this.within(instance.ts[0]!, horizon)) return undefined
      const event = this.nextIn(instance, horizon)
      if (event === 'later') return undefined
      if (event !== undefined) return event
      this.instanceIndex += 1
      this.frame = 0
      this.channel = 0
    }
  }

  /** Takes the event `peek` returned. */
  consume(): void {
    this.channel += 1
  }

  /** Whether a time is inside the entry's life and the horizon. */
  private within(time: number, horizon: number): boolean {
    return time <= horizon && time < this.entry.until
  }

  /** The next event of one instance; `undefined` when it has none left, `'later'` when the next is out of range. */
  private nextIn(instance: AnimInstance, horizon: number): EntryEvent | 'later' | undefined {
    for (; this.frame < instance.ts.length; this.frame += 1, this.channel = 0) {
      const time = instance.ts[this.frame]!
      if (!this.within(time, horizon)) return 'later'
      for (; this.channel < EVENT_CHANNELS.length; this.channel += 1) {
        const channel = EVENT_CHANNELS[this.channel]!
        const value = instance.vs[channel]?.[this.frame]
        if (fires(channel, value)) return { time, channel, value, instanceIndex: this.instanceIndex, frame: this.frame }
      }
    }
    return undefined
  }
}

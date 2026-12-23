import type { AuthorRecord, AuthorStrapCollection, PersoDoc, SceneListenRule } from 'codplay/scene/types'
import { EVENT_ACTION } from '@codplay/capsule-automation'
import type { ListContent, ListPrefix } from '../domain/list-types'
import { ListService } from '../domain/list-service'
import { createRevelationAction, createRevelationInitialStyle, createRevelationStartStyle } from '../../revelation/revelation-action'
import { revealListRowsStrap, type ListRevealConfiguration } from './list-reveal-strap'

export type ListEntryTriggerMode = 'live' | 'compiled-eventime'

export interface ListSceneBuildInput {
  readonly list: ListContent
  readonly idPrefix: string
  readonly partId: string
  readonly entryEventName?: string
  readonly entryTriggerMode?: ListEntryTriggerMode
  readonly exitEventName?: string
  readonly initiallyVisible?: boolean
}

export interface ListSceneBuild {
  readonly markup: string
  readonly persos: readonly PersoDoc<string>[]
  /** Initial story state for the List's live reveal strap. */
  readonly state: AuthorRecord
  readonly straps: AuthorStrapCollection
  readonly listen: readonly SceneListenRule[]
  readonly revealEventimes: readonly Readonly<{ name: string; startAt: number }>[]
}

const CLASS_BY_PREFIX: Readonly<Record<ListPrefix, string>> = {
  none: 'none',
  disc: 'disc',
  square: 'square',
  dash: 'dash',
  'lower-alpha': 'lower-alpha',
  decimal: 'decimal',
  'lower-roman': 'lower-roman',
  custom: 'custom',
}

/** Builds semantic list markup, row persos, and CodPlay reveal events. */
export class ListSceneBuilder {
  private readonly service: ListService = new ListService()

  /** Projects one List value without consulting the resource that hosts it. */
  public build(input: ListSceneBuildInput): ListSceneBuild {
    const { list } = input
    this.service.assertValid(list)
    const isOrdered = list.prefix === 'lower-alpha' || list.prefix === 'decimal' || list.prefix === 'lower-roman'
    const tag = isOrdered ? 'ol' : 'ul'
    const id = `${input.idPrefix}-list`
    const attrs = [
      `id="${id}"`,
      `class="elce-list-module elce-list-module--${CLASS_BY_PREFIX[list.prefix]}"`,
      `data-part="${input.partId}"`,
      ...(isOrdered ? [`start="${list.start}"`] : []),
    ].join(' ')
    let elapsedMs = 0
    const visibleRows = list.rows.filter((row) => row.text.trim().length > 0)
    const revealRows = visibleRows.map((row) => {
      elapsedMs += row.delayMs ?? list.intervalMs
      return {
        row,
        offsetMs: elapsedMs,
        revealEventName: `${input.idPrefix}:list:row:${row.id}:reveal`,
        hideEventName: `${input.idPrefix}:list:row:${row.id}:hide`,
      }
    })
    const rowStartStyle = { ...createRevelationStartStyle(list.transition), opacity: 0 }
    const rowVisibleStyle = { ...createRevelationInitialStyle(list.transition), opacity: 1 }
    const configuredRevealAction = createRevelationAction(list.transition, EVENT_ACTION.intro)
    const revealAction = Object.keys(configuredRevealAction).length === 0
      ? { style: rowVisibleStyle }
      : configuredRevealAction
    const persos = revealRows.map(({ row, revealEventName, hideEventName }): PersoDoc<string> => {
      const initial = {
        tag: 'li',
        content: row.text,
        ...(list.prefix === 'custom' ? { attr: { 'data-marker': list.customMarker } } : {}),
        ...(input.entryEventName === undefined ? {} : { style: input.initiallyVisible === true ? rowVisibleStyle : rowStartStyle }),
        move: { target: input.partId },
      }
      const actions = {
        ...(input.entryEventName === undefined ? {} : {
          [input.entryEventName]: { style: rowStartStyle },
          [revealEventName]: revealAction,
        }),
        ...(input.exitEventName === undefined ? {} : {
          [input.exitEventName]: { style: rowStartStyle },
          [hideEventName]: { style: rowStartStyle },
        }),
      }
      return { id: `${input.idPrefix}-row-${row.id}`, type: 'tag', initial, ...(Object.keys(actions).length === 0 ? {} : { actions }) }
    })
    const strapName = `${input.idPrefix}:list:reveal`
    const liveEntryEventName = input.entryTriggerMode === 'compiled-eventime' ? undefined : input.entryEventName
    const state = liveEntryEventName === undefined ? {} : {
      [strapName]: {
        rows: revealRows.map(({ revealEventName, hideEventName, offsetMs }) => ({ revealEventName, hideEventName, offsetMs })),
        pendingTimesKey: `${input.idPrefix}:list:pending-reveals`,
        entryEventName: liveEntryEventName,
        ...(input.exitEventName === undefined ? {} : { exitEventName: input.exitEventName }),
      } satisfies ListRevealConfiguration,
    }
    const straps: AuthorStrapCollection = liveEntryEventName === undefined
      ? {}
      : { [strapName]: revealListRowsStrap }
    const listen: readonly SceneListenRule[] = liveEntryEventName === undefined
      ? []
      : [
          { on: liveEntryEventName, straps: [strapName] },
          ...(input.exitEventName === undefined ? [] : [{ on: input.exitEventName, straps: [strapName] }]),
        ]
    const revealEventimes = revealRows.map((row) => ({ name: row.revealEventName, startAt: row.offsetMs }))
    return { markup: `<${tag} ${attrs}></${tag}>`, persos, state, straps, listen, revealEventimes }
  }
}


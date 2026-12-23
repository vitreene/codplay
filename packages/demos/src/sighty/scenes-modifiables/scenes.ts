import type { SightySceneSourceValue } from '@codplay/sighty'
import type { SceneDoc } from 'codplay/scene/types'
import { SIGHTY_SCENE_ROOT_CLASS_NAME } from '../scene-root-capsule'

/** Names of the public events that the layout's buttons emit and the host answers. */
export const ZONES_EVENTS = {
  replaceAPreserve: 'zones:replace-a-preserve',
  replaceARewind: 'zones:replace-a-rewind',
  addD: 'zones:add-d',
  removeC: 'zones:remove-c',
  restoreC: 'zones:restore-c',
  replaceLayout: 'zones:replace-layout',
} as const

/** Lists the buttons of the layout: the event each one emits and the text it shows. */
const ZONES_BUTTONS = [
  { event: ZONES_EVENTS.replaceAPreserve, label: 'Remplacer A (garder le temps)' },
  { event: ZONES_EVENTS.replaceARewind, label: 'Remplacer A (repartir de zéro)' },
  { event: ZONES_EVENTS.addD, label: 'Ajouter D et sa vue' },
  { event: ZONES_EVENTS.removeC, label: 'Retirer C et sa vue' },
  { event: ZONES_EVENTS.restoreC, label: 'Remettre C' },
  { event: ZONES_EVENTS.replaceLayout, label: 'Remplacer la mise en page' },
] as const

/** Number of seconds that a zone scene counts: its timeline lasts as long. */
const ZONE_SECONDS = 90

/** Titles of the successive versions of a zone scene, so that a replacement is visible. */
const ZONE_TITLES = ['première version', 'deuxième version', 'troisième version', 'quatrième version'] as const

/** Stylesheet of the layout: a header for the controls and a grid of four zones. */
const LAYOUT_STYLE_SHEET = `
.zones-layout { display: grid; grid-template-columns: 1fr 1fr; grid-template-rows: auto 1fr 1fr; gap: 0.5rem; padding: 0.5rem; width: 100%; height: 100%; }
.zones-layout__controls { grid-column: 1 / -1; display: flex; flex-wrap: wrap; align-items: center; gap: 0.5rem; }
.zones-layout__heading { margin: 0 1rem 0 0; font-size: 0.9rem; }
.zones-layout__zone { display: grid; min-width: 0; min-height: 0; border: 1px solid currentColor; }
.zones-layout__zone--a { grid-column: 1; grid-row: 2 / 4; }
.zones-layout__zone--b { grid-column: 2; grid-row: 2; }
.zones-layout__bottom { grid-column: 2; grid-row: 3; display: flex; gap: 0.5rem; min-width: 0; min-height: 0; }
.zones-layout__bottom > .zones-layout__zone { flex: 1 1 0; }
.zones-layout__button { font: inherit; }
`

/** Stylesheet of a zone scene: a centred block with the version, the title and the clock. */
const ZONE_STYLE_SHEET = `
.zones-scene { display: grid; place-content: center; gap: 0.25rem; text-align: center; }
.zones-scene__eyebrow { margin: 0; font-size: 0.8rem; }
.zones-scene__title { margin: 0; font-size: 1.1rem; }
.zones-scene__clock { margin: 0; font-size: 2rem; font-variant-numeric: tabular-nums; }
`

/** Builds the layout of the given version: a header with the buttons and four slots. */
export function createZonesLayout(version: number): SightySceneSourceValue {
  const sceneDoc: SceneDoc<string> = {
    id: `zones-layout-v${version}`,
    stories: {
      main: {
        id: 'main',
        persos: [
          {
            id: 'zones-layout-frame',
            type: 'layout',
            initial: {
              move: '@root',
              className: `${SIGHTY_SCENE_ROOT_CLASS_NAME} zones-layout`,
              markup: `
                <main id="zones-layout-root" class="zones-layout" data-version="${version}">
                  <header class="zones-layout__controls">
                    <h1 class="zones-layout__heading">Mise en page · version ${version}</h1>
                    <div data-part="zones:controls" class="zones-layout__controls"></div>
                  </header>
                  <section class="zones-layout__zone zones-layout__zone--a" data-part="zones:a"></section>
                  <section class="zones-layout__zone zones-layout__zone--b" data-part="zones:b"></section>
                  <div class="zones-layout__bottom">
                    <section class="zones-layout__zone" data-part="zones:c"></section>
                    <section class="zones-layout__zone" data-part="zones:d"></section>
                  </div>
                </main>
              `,
            },
          },
          ...(['a', 'b', 'c', 'd'] as const).map((zone) => ({
            id: `zones-slot-${zone}`,
            name: zone.toUpperCase(),
            type: 'slot' as const,
            initial: { move: { target: `zones:${zone}` } },
          })),
          ...ZONES_BUTTONS.map((button) => ({
            id: `zones-button-${button.event}`,
            type: 'tag' as const,
            initial: {
              tag: 'button',
              content: button.label,
              attr: { type: 'button' },
              className: 'zones-layout__button',
              move: { target: 'zones:controls' },
            },
            emit: { click: { event: { name: button.event, visibility: 'public' as const } } },
          })),
        ],
      },
    },
    eventimes: [],
    listen: [],
    tracks: {},
  }
  return { sceneDoc, styleSheet: LAYOUT_STYLE_SHEET }
}

/**
 * Builds one version of a zone scene: its zone letter, its version, a title and
 * a clock that counts the seconds of its own timeline. The clock is what makes
 * visible whether a replacement keeps the local time or starts again from zero.
 */
export function createZoneScene(zone: string, version: number): SightySceneSourceValue {
  const prefix = `zone-${zone}`
  const clockPart = `${prefix}:clock`
  const seconds = Array.from({ length: ZONE_SECONDS }, (_unused, index) => index + 1)
  const sceneDoc: SceneDoc<string> = {
    id: `${prefix}-v${version}`,
    stories: {
      main: {
        id: 'main',
        persos: [
          {
            id: `${prefix}-frame`,
            type: 'layout',
            initial: {
              move: '@root',
              className: `${SIGHTY_SCENE_ROOT_CLASS_NAME} zones-scene`,
              markup: `
                <section id="${prefix}-root" class="zones-scene" data-version="${version}">
                  <p class="zones-scene__eyebrow">Zone ${zone.toUpperCase()} · version ${version}</p>
                  <p class="zones-scene__title">${ZONE_TITLES[(version - 1) % ZONE_TITLES.length]}</p>
                  <p class="zones-scene__clock"><span data-part="${clockPart}"></span> s</p>
                </section>
              `,
            },
          },
          {
            id: `${prefix}-clock`,
            type: 'tag',
            initial: { tag: 'span', content: '0', move: { target: clockPart } },
            actions: Object.fromEntries(seconds.map((second) => [`${prefix}:tick:${second}`, { content: String(second) }])),
          },
        ],
        eventimes: seconds.map((second) => ({ name: `${prefix}:tick:${second}`, startAt: second * 1_000 })),
      },
    },
    eventimes: [{ name: 'sequence:end', startAt: ZONE_SECONDS * 1_000 }],
    listen: [],
    tracks: {},
  }
  return { sceneDoc, styleSheet: ZONE_STYLE_SHEET }
}

import { Sighty, type SightyMutationReloadPolicy } from '@codplay/sighty'
import { SIGHTY_SCENE_ROOT_STYLE_SHEET } from '../scene-root-capsule'
import { createZonesScenario, type ZonesSceneKey, type ZonesSlotName } from './scenario'
import { createZoneScene, createZonesLayout, ZONES_EVENTS } from './scenes'

/** The Sighty facade of this trial. */
type ZonesSighty = Sighty<ZonesSceneKey, ZonesSlotName>

/** Receives one line of the journal of what the host asked Sighty. */
type ZonesLogger = (message: string, level?: 'info' | 'warn' | 'error') => void

/**
 * Applies to a running Sighty the changes that the layout's buttons ask for. It
 * holds what the host has already done (versions, whether D and C exist), so
 * that a button pressed twice is answered rather than refused by Sighty.
 */
class ZonesHost {
  private readonly sighty: ZonesSighty
  private readonly log: ZonesLogger
  /** Current version of each scene the host replaces. */
  private readonly versions = { zoneA: 1, layout: 1 }
  private zoneDAdded = false
  private zoneCRemoved = false
  /** Runs the host's requests one after the other, in the order of the clicks. */
  private queue: Promise<void> = Promise.resolve()

  /** Creates the host over one Sighty and a journal. */
  constructor(sighty: ZonesSighty, log: ZonesLogger) {
    this.sighty = sighty
    this.log = log
  }

  /** Starts answering the layout's buttons and returns the function that stops it. */
  listen(): () => void {
    return this.sighty.runtime.events.onEvent((event) => {
      this.queue = this.queue.then(() => this.answer(event.name)).catch((error: unknown) => {
        this.log(`erreur : ${error instanceof Error ? error.message : String(error)}`, 'error')
      })
    })
  }

  /** Answers one button. */
  private async answer(eventName: string): Promise<void> {
    if (eventName === ZONES_EVENTS.replaceAPreserve) await this.replaceZoneA('preserve')
    else if (eventName === ZONES_EVENTS.replaceARewind) await this.replaceZoneA('rewind')
    else if (eventName === ZONES_EVENTS.addD) await this.addZoneD()
    else if (eventName === ZONES_EVENTS.removeC) await this.removeZoneC()
    else if (eventName === ZONES_EVENTS.restoreC) await this.restoreZoneC()
    else if (eventName === ZONES_EVENTS.replaceLayout) await this.replaceLayout()
  }

  /** Replaces the scene of zone A by its next version while it plays. */
  private async replaceZoneA(policy: SightyMutationReloadPolicy): Promise<void> {
    const version = ++this.versions.zoneA
    await this.sighty.runtime.mutate({
      kind: 'replace-scene',
      sceneKey: 'zone-a',
      source: createZoneScene('a', version),
    }, policy)
    this.log(`zone A remplacée : version ${version} (${policy})`)
  }

  /** Adds the scene of zone D with its view, then starts it. */
  private async addZoneD(): Promise<void> {
    if (this.zoneDAdded) {
      this.log('zone D déjà ajoutée', 'warn')
      return
    }
    await this.sighty.runtime.mutate([
      { kind: 'add-scene', sceneKey: 'zone-d', source: createZoneScene('d', 1) },
      { kind: 'add-view', parent: { path: 'layout-view' }, slot: 'D', id: 'view-zone-d', view: { view: { scene: 'zone-d' } } },
    ])
    await this.sighty.runtime.play('zone-d')
    this.zoneDAdded = true
    this.log('zone D ajoutée avec sa vue')
  }

  /** Removes the view of zone C, then its scene: slot C stays declared and empty. */
  private async removeZoneC(): Promise<void> {
    if (this.zoneCRemoved) {
      this.log('zone C déjà retirée', 'warn')
      return
    }
    await this.sighty.runtime.mutate([
      { kind: 'remove-view', target: { path: 'layout-view/C/view-zone-c' } },
      { kind: 'remove-scene', sceneKey: 'zone-c' },
    ])
    this.zoneCRemoved = true
    this.log('zone C retirée avec sa vue : le slot C reste déclaré, vide')
  }

  /** Adds the scene of zone C back with its view into the empty slot, then starts it. */
  private async restoreZoneC(): Promise<void> {
    if (!this.zoneCRemoved) {
      this.log('zone C déjà présente', 'warn')
      return
    }
    await this.sighty.runtime.mutate([
      { kind: 'add-scene', sceneKey: 'zone-c', source: createZoneScene('c', 1) },
      { kind: 'add-view', parent: { path: 'layout-view' }, slot: 'C', id: 'view-zone-c', view: { view: { scene: 'zone-c' } } },
    ])
    await this.sighty.runtime.play('zone-c')
    this.zoneCRemoved = false
    this.log('zone C remise avec sa vue')
  }

  /** Replaces the scene of the start view: the zones keep playing in the new layout. */
  private async replaceLayout(): Promise<void> {
    const version = ++this.versions.layout
    await this.sighty.runtime.mutate({
      kind: 'replace-scene',
      sceneKey: 'layout',
      source: createZonesLayout(version),
    })
    this.log(`mise en page remplacée : version ${version}`)
  }
}

/** Creates the Sighty of the trial and the host that answers its layout's buttons. */
export function createScenesModifiablesComposition(options: Readonly<{
  stage: HTMLElement
  onLog: ZonesLogger
}>): Readonly<{
  runtime: ZonesSighty['runtime']
  initialize: () => Promise<void>
  destroy: () => void
}> {
  const sighty: ZonesSighty = new Sighty({
    scenario: createZonesScenario(),
    runtime: {
      root: options.stage,
      instanceIds: {
        layout: 'zones-layout',
        'zone-a': 'zones-zone-a',
        'zone-b': 'zones-zone-b',
        'zone-c': 'zones-zone-c',
        'zone-d': 'zones-zone-d',
      },
      styles: [{ slot: 'zones-scene-root', cssText: SIGHTY_SCENE_ROOT_STYLE_SHEET }],
      codplay: {
        pauseOnDocumentHidden: false,
        engine: {
          diagnosticOutput: (diagnostic) => {
            options.onLog(
              `${diagnostic.code}: ${diagnostic.message}`,
              diagnostic.severity === 'warning' ? 'warn' : 'error',
            )
          },
        },
      },
    },
  })
  let stopListening: (() => void) | undefined

  return {
    runtime: sighty.runtime,
    initialize: async () => {
      await sighty.runtime.initialize()
      await sighty.runtime.playAll()
      stopListening = new ZonesHost(sighty, options.onLog).listen()
      options.onLog('Scènes modifiables prêtes : zones A, B et C en lecture, zone D vide.')
    },
    destroy: () => {
      stopListening?.()
      sighty.runtime.destroy()
    },
  }
}

import type { SightyPluginMessage, SightyPluginPort } from './plugin-port'

type PluginPortRecord = { port: SightyPluginPort }
type PluginPortSubscriber = {
  listener: (message: SightyPluginMessage) => void
  detach: (() => void) | undefined
}

/** Owns live plugin ports, pending inbound messages and event subscriptions. */
export class PluginPortRegistry {
  /** Live ports grouped by their stable authored perso id. */
  private readonly portsByPersoId = new Map<string, PluginPortRecord[]>()
  /** Subscribers waiting for or observing the newest live port for a perso id. */
  private readonly subscribersByPersoId = new Map<string, Set<PluginPortSubscriber>>()
  /** Inbound messages waiting for a scene component to finish initialization. */
  private readonly pendingMessagesByPersoId = new Map<string, SightyPluginMessage[]>()
  /** Ids whose queued messages are currently draining. */
  private readonly drainingPersoIds = new Set<string>()

  /** Registers one component occurrence and replays its queued messages in order. */
  register(persoId: string, port: SightyPluginPort): () => void {
    if (persoId.trim().length === 0) throw new Error('Sighty plugin perso id must be a non-empty string.')
    const record = { port }
    const ports = this.portsByPersoId.get(persoId) ?? []
    ports.push(record)
    this.portsByPersoId.set(persoId, ports)
    let initialized = false
    try {
      this.rebindSubscribers(persoId, record)
      this.drainPendingMessages(persoId, port)
      initialized = true
    } finally {
      if (!initialized) {
        this.drainingPersoIds.delete(persoId)
        this.removeRecord(persoId, record)
      }
    }
    let registered = true
    return () => {
      if (!registered) return
      registered = false
      this.removeRecord(persoId, record)
    }
  }

  /** Delivers a message to the newest port or queues it until that port registers. */
  receive(persoId: string, message: SightyPluginMessage): void {
    const port = this.portsByPersoId.get(persoId)?.at(-1)?.port
    if (port === undefined || this.drainingPersoIds.has(persoId)) {
      const pending = this.pendingMessagesByPersoId.get(persoId) ?? []
      pending.push(message)
      this.pendingMessagesByPersoId.set(persoId, pending)
      if (port !== undefined) this.drainPendingMessages(persoId, port)
      return
    }
    port.receive(message)
  }

  /** Subscribes to the newest port, following it when a replacement registers. */
  subscribe(persoId: string, listener: (message: SightyPluginMessage) => void): () => void {
    const subscriber: PluginPortSubscriber = { listener, detach: undefined }
    const subscribers = this.subscribersByPersoId.get(persoId) ?? new Set<PluginPortSubscriber>()
    subscribers.add(subscriber)
    this.subscribersByPersoId.set(persoId, subscribers)
    this.attach(subscriber, this.portsByPersoId.get(persoId)?.at(-1))

    let subscribed = true
    return () => {
      if (!subscribed) return
      subscribed = false
      subscriber.detach?.()
      const currentSubscribers = this.subscribersByPersoId.get(persoId)
      currentSubscribers?.delete(subscriber)
      if (currentSubscribers?.size === 0) this.subscribersByPersoId.delete(persoId)
    }
  }

  /** Removes every port, pending message and callback during runtime teardown. */
  clear(): void {
    for (const subscribers of this.subscribersByPersoId.values()) {
      for (const subscriber of subscribers) subscriber.detach?.()
    }
    this.portsByPersoId.clear()
    this.subscribersByPersoId.clear()
    this.pendingMessagesByPersoId.clear()
    this.drainingPersoIds.clear()
  }

  /** Drains queued messages in order while preserving messages received reentrantly. */
  private drainPendingMessages(persoId: string, port: SightyPluginPort): void {
    if (this.drainingPersoIds.has(persoId)) return
    this.drainingPersoIds.add(persoId)
    const pending = this.pendingMessagesByPersoId.get(persoId) ?? []
    while (pending.length > 0) port.receive(pending.shift()!)
    this.pendingMessagesByPersoId.delete(persoId)
    this.drainingPersoIds.delete(persoId)
  }

  /** Reattaches active subscribers to one replacement port. */
  private rebindSubscribers(persoId: string, record: PluginPortRecord): void {
    for (const subscriber of this.subscribersByPersoId.get(persoId) ?? []) {
      subscriber.detach?.()
      this.attach(subscriber, record)
    }
  }

  /** Attaches one subscriber to the current port when it exists. */
  private attach(subscriber: PluginPortSubscriber, record: PluginPortRecord | undefined): void {
    subscriber.detach = record?.port.onEmit(subscriber.listener)
  }

  /** Removes one occurrence and restores subscribers to the preceding live port. */
  private removeRecord(persoId: string, record: PluginPortRecord): void {
    const records = this.portsByPersoId.get(persoId)
    if (records === undefined) return
    const index = records.indexOf(record)
    if (index < 0) return
    const wasNewest = index === records.length - 1
    records.splice(index, 1)
    if (records.length === 0) this.portsByPersoId.delete(persoId)
    if (!wasNewest) return
    const previous = records.at(-1)
    for (const subscriber of this.subscribersByPersoId.get(persoId) ?? []) {
      subscriber.detach?.()
      this.attach(subscriber, previous)
    }
  }
}

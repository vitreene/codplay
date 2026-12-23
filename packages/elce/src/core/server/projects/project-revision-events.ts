interface RevisionSubscriber {
  send(revision: number | null): void
  sendStylesheet(cssText: string): void
  sendUnits(revision: number, keys: readonly string[]): void
  close(): void
}

/** Publishes committed project revisions to the readers of one mod. */
export class ProjectRevisionEvents {
  private readonly subscribers = new Map<string, Set<RevisionSubscriber>>()
  private closed = false

  /** Opens an event stream and registers it before the client reconciles its revision. */
  public subscribe(projectId: string, signal: AbortSignal): Response {
    if (this.closed || signal.aborted) return new Response(null, { status: 503 })

    const subscribers = this.subscribers.get(projectId) ?? new Set<RevisionSubscriber>()
    this.subscribers.set(projectId, subscribers)
    const encoder = new TextEncoder()

    /** Detaches a stream when its request ends or its reader cancels. */
    const unsubscribe = () => {
      signal.removeEventListener('abort', subscriber.close)
      if (subscribers.delete(subscriber) && subscribers.size === 0) this.subscribers.delete(projectId)
    }
    const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>()
    const writer = writable.getWriter()
    const subscriber: RevisionSubscriber = {
      send: (revision) => { void writer.write(encoder.encode(`data: ${revision}\n\n`)).catch(unsubscribe) },
      sendStylesheet: (cssText) => {
        void writer.write(encoder.encode(`event: css\ndata: ${JSON.stringify(cssText)}\n\n`)).catch(unsubscribe)
      },
      sendUnits: (revision, keys) => {
        void writer.write(encoder.encode(`event: units\ndata: ${JSON.stringify({ revision, keys })}\n\n`)).catch(unsubscribe)
      },
      close: () => {
        unsubscribe()
        void writer.close().catch(() => undefined)
      },
    }
    subscribers.add(subscriber)
    signal.addEventListener('abort', subscriber.close, { once: true })
    void writer.closed.then(unsubscribe, unsubscribe)
    void writer.write(encoder.encode(': connected\n\n')).catch(unsubscribe)

    return new Response(readable, {
      headers: { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-store' },
    })
  }

  /** Sends a revision, or null when the project was deleted. */
  public publish(projectId: string, revision: number | null): void {
    this.subscribers.get(projectId)?.forEach((subscriber) => subscriber.send(revision))
  }

  /** Sends the revision a patch produced with the keys of the units it wrote. */
  public publishUnits(projectId: string, revision: number, keys: readonly string[]): void {
    this.subscribers.get(projectId)?.forEach((subscriber) => subscriber.sendUnits(revision, keys))
  }

  /** Sends a compiled stylesheet without changing the project's document revision. */
  public publishStylesheet(projectId: string, cssText: string): void {
    this.subscribers.get(projectId)?.forEach((subscriber) => subscriber.sendStylesheet(cssText))
  }

  /** Finishes streams before the HTTP listener shuts down. */
  public close(): void {
    this.closed = true
    this.subscribers.forEach((subscribers) => subscribers.forEach((subscriber) => subscriber.close()))
  }
}

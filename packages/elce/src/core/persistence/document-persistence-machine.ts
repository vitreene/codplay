import { assign, setup } from 'xstate'

export type DocumentPersistenceJobResult = Readonly<{
  fullImageWritten: boolean
  detached: boolean
}>

export type DocumentPersistenceJob = Readonly<{
  kind: 'save' | 'maintenance'
  run(needsFullImage: boolean): Promise<DocumentPersistenceJobResult>
  reportFailure(error: unknown): void
}>

type DocumentPersistenceContext = Readonly<{
  jobs: readonly DocumentPersistenceJob[]
  lastSaveError: unknown | null
  needsFullImage: boolean
  restoreReturnState: 'prepared' | 'listening'
}>

type DocumentPersistenceEvent =
  | Readonly<{ type: 'RESTORE.START' }>
  | Readonly<{ type: 'RESTORE.SUCCEEDED' }>
  | Readonly<{ type: 'RESTORE.FAILED' }>
  | Readonly<{ type: 'ATTACH' }>
  | Readonly<{ type: 'DETACH.START' }>
  | Readonly<{ type: 'DETACH.COMPLETE' }>
  | Readonly<{ type: 'WRITE.QUEUE'; job: DocumentPersistenceJob }>
  | Readonly<{ type: 'WRITE.SUCCEEDED'; result: DocumentPersistenceJobResult }>
  | Readonly<{ type: 'WRITE.FAILED'; error: unknown }>
  | Readonly<{ type: 'COMPACTION.SCHEDULED' }>
  | Readonly<{ type: 'COMPACTION.CANCELLED' }>
  | Readonly<{ type: 'COMPACTION.ELAPSED' }>

/** Owns local persistence lifecycle, serialized writes, failures, and compaction scheduling. */
export const documentPersistenceMachine = setup({
  types: {
    context: {} as DocumentPersistenceContext,
    events: {} as DocumentPersistenceEvent,
  },
  actions: {
    restoreToPrepared: assign({ restoreReturnState: 'prepared' }),
    restoreToListening: assign({ restoreReturnState: 'listening' }),
    enqueueWrite: assign(({ context, event }) => event.type === 'WRITE.QUEUE'
      ? { jobs: [...context.jobs, event.job] }
      : {}),
    startWrite: ({ context, self }) => {
      const job = context.jobs[0]
      if (job === undefined) return
      void job.run(context.needsFullImage).then(
        (result) => self.send({ type: 'WRITE.SUCCEEDED', result }),
        (error: unknown) => self.send({ type: 'WRITE.FAILED', error }),
      )
    },
    finishWrite: assign(({ context, event, self }) => {
      const job = context.jobs[0]
      if (event.type !== 'WRITE.SUCCEEDED' || job === undefined) return {}
      if (event.result.detached) self.send({ type: 'DETACH.COMPLETE' })
      return {
        jobs: context.jobs.slice(1),
        lastSaveError: job.kind === 'save' ? null : context.lastSaveError,
        needsFullImage: event.result.fullImageWritten ? false : context.needsFullImage,
      }
    }),
    failWrite: assign(({ context, event }) => {
      const job = context.jobs[0]
      if (event.type !== 'WRITE.FAILED' || job === undefined) return {}
      job.reportFailure(event.error)
      return {
        jobs: context.jobs.slice(1),
        lastSaveError: job.kind === 'save' ? event.error : context.lastSaveError,
        needsFullImage: job.kind === 'save' ? true : context.needsFullImage,
      }
    }),
  },
  guards: {
    hasQueuedWrites: ({ context }) => context.jobs.length > 0,
    restoresToListening: ({ context }) => context.restoreReturnState === 'listening',
  },
}).createMachine({
  id: 'document-persistence',
  type: 'parallel',
  context: {
    jobs: [],
    lastSaveError: null,
    needsFullImage: false,
    restoreReturnState: 'prepared',
  },
  states: {
    lifecycle: {
      initial: 'restoring',
      states: {
        restoring: {
          on: {
            'RESTORE.SUCCEEDED': [
              { guard: 'restoresToListening', target: 'listening' },
              { target: 'prepared' },
            ],
            'RESTORE.FAILED': [
              { guard: 'restoresToListening', target: 'listening' },
              { target: 'restoreFailed' },
            ],
          },
        },
        prepared: {
          on: {
            ATTACH: 'listening',
            'RESTORE.START': { target: 'restoring', actions: 'restoreToPrepared' },
            'DETACH.START': 'detaching',
          },
        },
        listening: {
          on: {
            'RESTORE.START': { target: 'restoring', actions: 'restoreToListening' },
            'DETACH.START': 'detaching',
          },
        },
        restoreFailed: {
          on: {
            'RESTORE.START': 'restoring',
            'DETACH.START': 'detached',
          },
        },
        detaching: {
          on: { 'DETACH.COMPLETE': 'detached' },
        },
        detached: {},
      },
    },
    writes: {
      initial: 'idle',
      states: {
        idle: {
          on: {
            'WRITE.QUEUE': { target: 'writing', actions: 'enqueueWrite' },
          },
        },
        writing: {
          entry: 'startWrite',
          on: {
            'WRITE.QUEUE': { actions: 'enqueueWrite' },
            'WRITE.SUCCEEDED': { target: 'settling', actions: 'finishWrite' },
            'WRITE.FAILED': { target: 'settling', actions: 'failWrite' },
          },
        },
        settling: {
          always: [
            { guard: 'hasQueuedWrites', target: 'writing', reenter: true },
            { target: 'idle' },
          ],
        },
      },
    },
    compaction: {
      initial: 'idle',
      states: {
        idle: {
          on: { 'COMPACTION.SCHEDULED': 'waiting' },
        },
        waiting: {
          on: {
            'COMPACTION.SCHEDULED': { target: 'waiting', reenter: true },
            'COMPACTION.CANCELLED': 'idle',
            'COMPACTION.ELAPSED': 'idle',
          },
        },
      },
    },
  },
})

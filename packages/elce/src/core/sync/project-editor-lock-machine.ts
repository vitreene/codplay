import { assign, setup } from 'xstate'

type ProjectEditorLockContext = Readonly<{
  wantsAccess: boolean
  forceInProgress: boolean
  priorityFailureCount: number
  filePickerHandoffPending: boolean
}>

type ProjectEditorLockEvent =
  | Readonly<{ type: 'START' }>
  | Readonly<{ type: 'STOP' }>
  | Readonly<{ type: 'ACCESS.WANT' }>
  | Readonly<{ type: 'ACCESS.UNWANT' }>
  | Readonly<{ type: 'ACCESS.REQUEST' }>
  | Readonly<{ type: 'ACCESS.GRANT.START' }>
  | Readonly<{ type: 'ACCESS.GRANT.SUCCEEDED' }>
  | Readonly<{ type: 'ACCESS.GRANT.DENIED' }>
  | Readonly<{ type: 'ACCESS.GRANT.FAILED' }>
  | Readonly<{ type: 'ACCESS.SUSPEND.START' }>
  | Readonly<{ type: 'ACCESS.SUSPEND.SUCCEEDED' }>
  | Readonly<{ type: 'ACCESS.SUSPEND.FAILED' }>
  | Readonly<{ type: 'ACCESS.LOST.START' }>
  | Readonly<{ type: 'ACCESS.LOST.COMPLETE' }>
  | Readonly<{ type: 'ACCESS.RELEASED' }>
  | Readonly<{ type: 'FORCE.START' }>
  | Readonly<{ type: 'FORCE.COMPLETE' }>
  | Readonly<{ type: 'PRIORITY.FAILURE' }>
  | Readonly<{ type: 'PICKER.OPEN' }>
  | Readonly<{ type: 'PICKER.EVENT' }>
  | Readonly<{ type: 'PICKER.HANDOFF' }>
  | Readonly<{ type: 'PICKER.FINISH' }>

/** Models the local access lifecycle and native file-picker exception. */
export const projectEditorLockMachine = setup({
  types: {
    context: {} as ProjectEditorLockContext,
    events: {} as ProjectEditorLockEvent,
  },
  actions: {
    wantsAccess: assign({ wantsAccess: true }),
    doesNotWantAccess: assign({ wantsAccess: false }),
    startForce: assign({ forceInProgress: true, wantsAccess: true }),
    finishForce: assign({ forceInProgress: false }),
    recordPriorityFailure: assign(({ context }) => ({ priorityFailureCount: context.priorityFailureCount + 1 })),
    resetPriorityFailures: assign({ priorityFailureCount: 0 }),
    rememberPickerHandoff: assign({ filePickerHandoffPending: true }),
    clearPickerHandoff: assign({ filePickerHandoffPending: false }),
  },
  guards: {
    wantsAccess: ({ context }) => context.wantsAccess,
  },
}).createMachine({
  id: 'project-editor-lock',
  type: 'parallel',
  context: {
    wantsAccess: false,
    forceInProgress: false,
    priorityFailureCount: 0,
    filePickerHandoffPending: false,
  },
  on: {
    'ACCESS.WANT': { actions: 'wantsAccess' },
    'ACCESS.UNWANT': { actions: 'doesNotWantAccess' },
    'FORCE.START': { actions: 'startForce' },
    'FORCE.COMPLETE': { actions: 'finishForce' },
    'PRIORITY.FAILURE': { actions: 'recordPriorityFailure' },
    'PICKER.HANDOFF': { actions: 'rememberPickerHandoff' },
  },
  states: {
    window: {
      initial: 'stopped',
      states: {
        stopped: { on: { START: 'running' } },
        running: { on: { STOP: 'stopped' } },
      },
    },
    access: {
      initial: 'idle',
      states: {
        idle: {
          on: {
            'ACCESS.REQUEST': { target: 'waiting', actions: 'wantsAccess' },
            'ACCESS.GRANT.START': 'granting',
          },
        },
        waiting: {
          on: {
            'ACCESS.REQUEST': { actions: 'wantsAccess' },
            'ACCESS.GRANT.START': 'granting',
          },
        },
        granting: {
          on: {
            'ACCESS.GRANT.SUCCEEDED': { target: 'active', actions: 'resetPriorityFailures' },
            'ACCESS.GRANT.DENIED': [
              { guard: 'wantsAccess', target: 'waiting' },
              { target: 'idle' },
            ],
            'ACCESS.GRANT.FAILED': [
              { guard: 'wantsAccess', target: 'waiting' },
              { target: 'idle' },
            ],
          },
        },
        active: {
          initial: 'ready',
          states: {
            ready: {
              on: {
                'ACCESS.SUSPEND.START': '#project-editor-lock.access.suspending',
                'ACCESS.LOST.START': '#project-editor-lock.access.lost',
              },
            },
            releaseFailed: {
              on: {
                'ACCESS.SUSPEND.START': '#project-editor-lock.access.suspending',
                'ACCESS.LOST.START': '#project-editor-lock.access.lost',
              },
            },
          },
          on: {
            'ACCESS.RELEASED': [
              { guard: 'wantsAccess', target: 'waiting' },
              { target: 'idle' },
            ],
          },
        },
        suspending: {
          on: {
            'ACCESS.SUSPEND.SUCCEEDED': [
              { guard: 'wantsAccess', target: 'waiting' },
              { target: 'idle' },
            ],
            'ACCESS.SUSPEND.FAILED': 'active.releaseFailed',
            'ACCESS.LOST.START': 'lost',
          },
        },
        lost: {
          on: {
            'ACCESS.LOST.COMPLETE': [
              { guard: 'wantsAccess', target: 'waiting' },
              { target: 'idle' },
            ],
            'ACCESS.RELEASED': [
              { guard: 'wantsAccess', target: 'waiting' },
              { target: 'idle' },
            ],
          },
        },
      },
    },
    filePicker: {
      initial: 'closed',
      states: {
        closed: {
          on: { 'PICKER.OPEN': { target: 'awaitingEvent', actions: 'clearPickerHandoff' } },
        },
        awaitingEvent: {
          on: {
            'PICKER.EVENT': 'eventReceived',
            'PICKER.FINISH': { target: 'closed', actions: 'clearPickerHandoff' },
          },
        },
        eventReceived: {
          on: { 'PICKER.FINISH': { target: 'closed', actions: 'clearPickerHandoff' } },
        },
      },
    },
  },
})

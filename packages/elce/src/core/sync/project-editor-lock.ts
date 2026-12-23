import { createActor } from 'xstate'
import { PROJECT_EDIT_ACCESS_CHECK_MS } from '../persistence/project-api/project-api-config'
import { projectEditorLockMachine } from './project-editor-lock-machine'

type ProjectEditorLockMessage =
  | Readonly<{ type: 'request'; projectId: string; senderId: string }>
  | Readonly<{ type: 'force'; projectId: string; senderId: string }>

const ACCESS_RECOVERY_FAILURE_LIMIT = 3
const ACCESS_WAIT_RECOVERY_MS = 5000
const FILE_PICKER_FOCUS_FALLBACK_MS = 50

export interface ProjectEditorLockLifecycle {
  onAccessWaiting(): void
  onAccessGranted(force?: boolean): Promise<boolean | void>
  onAccessSuspending(): Promise<void>
  onAccessPriorityRequest?(): Promise<boolean>
  onAccessBusy?(): boolean
  onAccessRenewal?(): Promise<boolean>
  onAccessCheck?(): Promise<boolean>
  onAccessLost?(error: unknown): Promise<void>
  onAccessRecoveryRequired?(error: unknown): void
  onAccessError(error: unknown): void
}

/** Gives one same-origin Elcé window edit access to a project at a time. */
export class ProjectEditorLock {
  private readonly projectId: string
  private readonly instanceId: string
  private readonly lifecycle: ProjectEditorLockLifecycle
  private readonly channel: BroadcastChannel
  private readonly lockName: string
  private readonly actor = createActor(projectEditorLockMachine).start()
  private accessRequest: Promise<void> | null = null
  private releaseLock: (() => void) | null = null
  private releaseTask: Promise<void> | null = null
  private accessWaitTimer: ReturnType<typeof setTimeout> | null = null
  private accessCheckTimer: ReturnType<typeof setInterval> | null = null
  private accessCheckTask: Promise<void> | null = null
  private priorityRequest: Promise<void> | null = null
  private filePickerFocusTimer: ReturnType<typeof setTimeout> | null = null

  public constructor(projectId: string, lifecycle: ProjectEditorLockLifecycle) {
    this.projectId = projectId
    this.lifecycle = lifecycle
    this.instanceId = crypto.randomUUID()
    this.lockName = `elce-project:${projectId}`
    this.channel = new BroadcastChannel(this.lockName)
  }

  /** Starts lock requests only while this visible window has focus. */
  public start(): void {
    if (this.isRunning()) return
    this.actor.send({ type: 'START' })
    this.channel.addEventListener('message', this.onMessage)
    document.addEventListener('visibilitychange', this.onVisibilityChange)
    document.addEventListener('click', this.onFilePickerClick, true)
    document.addEventListener('change', this.onFilePickerEnd, true)
    document.addEventListener('cancel', this.onFilePickerEnd, true)
    window.addEventListener('blur', this.onBlur)
    window.addEventListener('focus', this.onFocus)
    window.addEventListener('pointerdown', this.onUserInteraction, true)
    window.addEventListener('keydown', this.onUserInteraction, true)
    window.addEventListener('online', this.onOnline)
    window.addEventListener('pagehide', this.onPageHide)
    if (this.pageCanEdit()) this.requestAccess()
    else this.lifecycle.onAccessWaiting()
  }

  /** Bypasses a held browser lock and asks the server to replace its current grant. */
  public forceAccess(): void {
    if (!this.pageCanEdit() || this.ownsAccess() || this.forceIsInProgress()) return
    this.clearAccessWaitTimer()
    this.actor.send({ type: 'FORCE.START' })
    this.lifecycle.onAccessWaiting()
    this.channel.postMessage({ type: 'force', projectId: this.projectId, senderId: this.instanceId } satisfies ProjectEditorLockMessage)
    void this.holdAccess(false, true).finally(() => {
      this.actor.send({ type: 'FORCE.COMPLETE' })
      if (this.wantsAccess() && this.pageCanEdit() && !this.ownsAccess()) this.requestAccess()
    })
  }

  /** Suspends this window before releasing its project lock. */
  public async stop(): Promise<void> {
    if (!this.isRunning()) return
    this.actor.send({ type: 'ACCESS.UNWANT' })
    this.clearAccessWaitTimer()
    await this.releaseAccess()
    this.actor.send({ type: 'STOP' })
    this.channel.removeEventListener('message', this.onMessage)
    document.removeEventListener('visibilitychange', this.onVisibilityChange)
    document.removeEventListener('click', this.onFilePickerClick, true)
    document.removeEventListener('change', this.onFilePickerEnd, true)
    document.removeEventListener('cancel', this.onFilePickerEnd, true)
    window.removeEventListener('blur', this.onBlur)
    window.removeEventListener('focus', this.onFocus)
    window.removeEventListener('pointerdown', this.onUserInteraction, true)
    window.removeEventListener('keydown', this.onUserInteraction, true)
    window.removeEventListener('online', this.onOnline)
    window.removeEventListener('pagehide', this.onPageHide)
    this.clearFilePickerFocusTimer()
    this.channel.close()
    this.actor.stop()
  }

  /** Requests or releases access as this window changes visibility. */
  private readonly onVisibilityChange = (): void => {
    if (document.visibilityState === 'hidden') {
      if (this.filePickerIsOpen()) return
      this.actor.send({ type: 'ACCESS.UNWANT' })
      this.clearAccessWaitTimer()
      void this.releaseAccess().catch(() => undefined)
      return
    }
    if (document.visibilityState === 'visible') {
      if (this.filePickerIsOpen() && this.pageCanEdit()) {
        if (this.filePickerEventReceived()) this.finishFilePicker()
        else this.scheduleFilePickerFocusFallback()
        return
      }
      this.retry()
    }
  }

  /** Suspends editing on focus loss unless the native file chooser is still open. */
  private readonly onBlur = (): void => {
    if (this.filePickerIsOpen()) return
    this.actor.send({ type: 'ACCESS.UNWANT' })
    this.clearAccessWaitTimer()
    void this.releaseAccess().catch(() => undefined)
  }

  /** Closes a returned file chooser or requests an active lock after ordinary focus loss. */
  private readonly onFocus = (): void => {
    if (this.filePickerIsOpen()) {
      if (this.filePickerEventReceived()) this.finishFilePicker()
      else this.scheduleFilePickerFocusFallback()
      return
    }
    this.retry()
  }

  /** Tracks a file picker interaction before its native dialog can move focus. */
  private readonly onFilePickerClick = (event: Event): void => {
    if (!isFileInputEvent(event)) return
    this.clearFilePickerFocusTimer()
    this.actor.send({ type: 'PICKER.OPEN' })
  }

  /** Records selection after input handlers and closes the focus exception when focus returns. */
  private readonly onFilePickerEnd = (event: Event): void => {
    if (!this.filePickerIsOpen() || !isFileInputEvent(event)) return
    queueMicrotask(() => {
      this.actor.send({ type: 'PICKER.EVENT' })
      if (this.pageCanEdit()) this.finishFilePicker()
    })
  }

  /** Requests edit priority after interaction in a confirmed, focused reader. */
  private readonly onUserInteraction = (): void => {
    if (!this.pageCanEdit() || this.ownsAccess() || this.forceIsInProgress() || this.priorityRequest !== null) return
    this.priorityRequest = (async () => {
      try {
        if (await this.lifecycle.onAccessPriorityRequest?.() !== true) return
        if (!this.pageCanEdit() || this.ownsAccess() || this.forceIsInProgress()) return
        this.forceAccess()
      } catch (error) {
        this.recordPriorityFailure(error)
      }
    })().finally(() => {
      this.priorityRequest = null
    })
  }

  /** Retries a held grant or an unfinished handoff when the network returns. */
  private readonly onOnline = (): void => {
    this.retry()
  }

  /** Retries a retained lock handoff or requests an available local lock. */
  public retry(): void {
    if (this.pageCanEdit()) this.actor.send({ type: 'ACCESS.WANT' })
    if (this.ownsAccess() && this.grantReady()) {
      if (this.releaseFailed()) {
        void this.releaseAccess().catch(() => undefined)
        return
      }
      void this.checkAccess()
      return
    }
    this.requestAccess()
  }

  /** Releases ownership on page navigation or closure. */
  private readonly onPageHide = (): void => {
    this.actor.send({ type: 'ACCESS.UNWANT' })
    this.clearAccessWaitTimer()
    void this.releaseAccess().catch(() => undefined)
  }

  /** Yields to a same-origin request or locally suspends after a forced takeover. */
  private readonly onMessage = (event: MessageEvent<unknown>): void => {
    const message = readLockMessage(event.data)
    if (message === null || message.projectId !== this.projectId || message.senderId === this.instanceId) return
    if (message.type === 'force') {
      this.actor.send({ type: 'ACCESS.UNWANT' })
      this.clearAccessWaitTimer()
      void this.loseAccess(new Error('edit_access_lost'))
      return
    }
    if (this.ownsAccess()) {
      if (this.filePickerIsOpen()) {
        this.actor.send({ type: 'PICKER.HANDOFF' })
        return
      }
      this.actor.send({ type: 'ACCESS.UNWANT' })
      void this.releaseAccess().catch(() => undefined)
    }
  }

  /** Queues an exclusive native lock and announces the request to its current owner. */
  private requestAccess(): void {
    if (!this.pageCanEdit() || this.forceIsInProgress()) return
    this.actor.send({ type: 'ACCESS.REQUEST' })
    if (this.accessRequest !== null) {
      this.startAccessWaitTimer()
      return
    }
    this.lifecycle.onAccessWaiting()
    this.startAccessWaitTimer()
    this.channel.postMessage({ type: 'request', projectId: this.projectId, senderId: this.instanceId } satisfies ProjectEditorLockMessage)

    this.accessRequest = navigator.locks.request(this.lockName, { mode: 'exclusive' }, async (lock) => {
      if (lock === null || this.ownsAccess() || this.forceIsInProgress() || !this.wantsAccess() || !this.pageCanEdit()) return
      this.clearAccessWaitTimer()
      await this.holdAccess(true, false)
    }).catch((error: unknown) => {
      this.actor.send({ type: 'ACCESS.UNWANT' })
      this.actor.send({ type: 'ACCESS.GRANT.FAILED' })
      this.clearAccessWaitTimer()
      this.lifecycle.onAccessError(error)
    }).finally(() => {
      this.accessRequest = null
      if (this.wantsAccess() && !this.forceIsInProgress() && this.pageCanEdit()) this.requestAccess()
    })
  }

  /** Keeps the editor session until it is safely suspended, with or without a native lock. */
  private async holdAccess(nativeLockOwned: boolean, force: boolean): Promise<void> {
    if (this.ownsAccess()) return
    this.clearAccessWaitTimer()
    let release!: () => void
    const released = new Promise<void>((resolve) => { release = resolve })
    this.releaseLock = release
    this.actor.send({ type: 'ACCESS.GRANT.START' })

    try {
      const granted = await this.lifecycle.onAccessGranted(force)
      if (granted === false) {
        this.actor.send({ type: 'ACCESS.UNWANT' })
        this.actor.send({ type: 'ACCESS.GRANT.DENIED' })
        if (force) this.recordPriorityFailure(new Error('edit_access_occupied'))
        release()
        return
      }
      this.actor.send({ type: 'ACCESS.GRANT.SUCCEEDED' })
      this.startAccessChecks()
      if (!this.wantsAccess() || !this.pageCanEdit()) await this.releaseAccess().catch(() => undefined)
      await released
    } catch (error) {
      this.actor.send({ type: 'ACCESS.UNWANT' })
      this.actor.send({ type: 'ACCESS.GRANT.FAILED' })
      if (force) this.recordPriorityFailure(error)
      else this.lifecycle.onAccessError(error)
      release()
    } finally {
      this.stopAccessChecks()
      this.releaseLock = null
      this.actor.send({ type: 'ACCESS.RELEASED' })
      if (!nativeLockOwned && this.wantsAccess() && this.pageCanEdit()) this.requestAccess()
    }
  }

  /** Checks the current grant and suspends local editing if another page replaced it. */
  private checkAccess(): Promise<void> {
    if (!this.ownsAccess() || !this.grantReady()) return Promise.resolve()
    if (this.accessCheckTask !== null) return this.accessCheckTask
    this.accessCheckTask = (async () => {
      try {
        const renewalRequired = this.filePickerIsOpen() || this.lifecycle.onAccessBusy?.() === true
        const accessState = renewalRequired
          ? await this.lifecycle.onAccessRenewal?.() ?? await this.lifecycle.onAccessCheck?.()
          : await this.lifecycle.onAccessCheck?.()
        if (accessState === false) await this.loseAccess(new Error('edit_access_lost'))
      } catch (error) {
        await this.loseAccess(error)
      } finally {
        this.accessCheckTask = null
      }
    })()
    return this.accessCheckTask
  }

  /** Polls grant ownership while this page holds the browser lock. */
  private startAccessChecks(): void {
    this.stopAccessChecks()
    if (this.lifecycle.onAccessCheck === undefined && this.lifecycle.onAccessRenewal === undefined) return
    this.accessCheckTimer = setInterval(() => { void this.checkAccess() }, PROJECT_EDIT_ACCESS_CHECK_MS)
  }

  /** Stops grant polling after the access is released or lost. */
  private stopAccessChecks(): void {
    if (this.accessCheckTimer !== null) clearInterval(this.accessCheckTimer)
    this.accessCheckTimer = null
  }

  /** Exposes the existing recovery controls when a native lock never resolves. */
  private startAccessWaitTimer(): void {
    if (this.accessWaitTimer !== null || this.lifecycle.onAccessRecoveryRequired === undefined) return
    this.accessWaitTimer = setTimeout(() => {
      this.accessWaitTimer = null
      if (this.accessRequest === null || !this.wantsAccess() || !this.pageCanEdit() || this.ownsAccess()) return
      this.lifecycle.onAccessRecoveryRequired?.(new Error('edit_access_wait_timeout'))
    }, ACCESS_WAIT_RECOVERY_MS)
  }

  /** Clears the timer that makes a long native-lock wait recoverable. */
  private clearAccessWaitTimer(): void {
    if (this.accessWaitTimer === null) return
    clearTimeout(this.accessWaitTimer)
    this.accessWaitTimer = null
  }

  /** Suspends local editing without publishing through an unavailable or revoked grant. */
  private async loseAccess(error: unknown): Promise<void> {
    if (!this.ownsAccess() || !this.grantReady()) return
    this.actor.send({ type: 'ACCESS.UNWANT' })
    this.actor.send({ type: 'ACCESS.LOST.START' })
    this.stopAccessChecks()
    try {
      await this.lifecycle.onAccessLost?.(error)
    } catch (lossError) {
      this.lifecycle.onAccessError(lossError)
    } finally {
      this.lifecycle.onAccessError(error)
      this.actor.send({ type: 'ACCESS.LOST.COMPLETE' })
      this.releaseLock?.()
    }
  }

  /** Delays recovery messaging until repeated interaction requests have failed. */
  private recordPriorityFailure(error: unknown): void {
    this.actor.send({ type: 'PRIORITY.FAILURE' })
    if (this.actor.getSnapshot().context.priorityFailureCount < ACCESS_RECOVERY_FAILURE_LIMIT) return
    this.lifecycle.onAccessRecoveryRequired?.(error)
  }

  /** Reads whether the lock lifecycle accepts browser focus events. */
  private isRunning(): boolean {
    return this.actor.getSnapshot().matches({ window: 'running' })
  }

  /** Reads whether this window is acquiring, holding, or releasing local edit access. */
  private ownsAccess(): boolean {
    const snapshot = this.actor.getSnapshot()
    return snapshot.matches({ access: 'granting' })
      || snapshot.matches({ access: 'active' })
      || snapshot.matches({ access: 'suspending' })
      || snapshot.matches({ access: 'lost' })
  }

  /** Reads whether access has been confirmed and can be suspended or checked. */
  private grantReady(): boolean {
    const snapshot = this.actor.getSnapshot()
    return snapshot.matches({ access: 'active' }) || snapshot.matches({ access: 'suspending' })
  }

  /** Reads whether this window still intends to acquire edit access. */
  private wantsAccess(): boolean {
    return this.actor.getSnapshot().context.wantsAccess
  }

  /** Reads whether a forced server-grant request is running. */
  private forceIsInProgress(): boolean {
    return this.actor.getSnapshot().context.forceInProgress
  }

  /** Reads whether the native file chooser currently owns focus. */
  private filePickerIsOpen(): boolean {
    const snapshot = this.actor.getSnapshot()
    return snapshot.matches({ filePicker: 'awaitingEvent' }) || snapshot.matches({ filePicker: 'eventReceived' })
  }

  /** Reads whether the native file chooser delivered its change or cancel event. */
  private filePickerEventReceived(): boolean {
    return this.actor.getSnapshot().matches({ filePicker: 'eventReceived' })
  }

  /** Reads whether the latest suspension attempt failed and can be retried. */
  private releaseFailed(): boolean {
    return this.actor.getSnapshot().matches({ access: { active: 'releaseFailed' } })
  }

  /** Checks whether this running editor window is currently eligible to edit. */
  private pageCanEdit(): boolean {
    return this.isRunning() && document.visibilityState === 'visible' && document.hasFocus()
  }

  /** Delays picker completion briefly so a browser can dispatch its file change event first. */
  private scheduleFilePickerFocusFallback(): void {
    this.clearFilePickerFocusTimer()
    this.filePickerFocusTimer = setTimeout(() => {
      this.filePickerFocusTimer = null
      this.finishFilePicker()
    }, FILE_PICKER_FOCUS_FALLBACK_MS)
  }

  /** Ends the focus exception and performs any normal access handoff that was waiting. */
  private finishFilePicker(): void {
    if (!this.filePickerIsOpen()) return
    if (!this.pageCanEdit()) return
    const handoffPending = this.actor.getSnapshot().context.filePickerHandoffPending
    this.actor.send({ type: 'PICKER.FINISH' })
    this.clearFilePickerFocusTimer()
    if (handoffPending) {
      this.actor.send({ type: 'ACCESS.UNWANT' })
      void this.releaseAccess().catch(() => undefined)
      return
    }
    this.retry()
  }

  /** Clears the fallback timer used when a native chooser returns focus without a file event. */
  private clearFilePickerFocusTimer(): void {
    if (this.filePickerFocusTimer === null) return
    clearTimeout(this.filePickerFocusTimer)
    this.filePickerFocusTimer = null
  }

  /** Waits for XState and IndexedDB to settle before handing the lock over. */
  private async releaseAccess(): Promise<void> {
    if (!this.ownsAccess() || !this.grantReady() || this.releaseLock === null) return
    if (this.releaseTask !== null) return this.releaseTask

    this.releaseTask = (async () => {
      this.actor.send({ type: 'ACCESS.SUSPEND.START' })
      try {
        await this.lifecycle.onAccessSuspending()
        this.actor.send({ type: 'ACCESS.SUSPEND.SUCCEEDED' })
        this.stopAccessChecks()
        this.releaseLock?.()
      } catch (error) {
        this.actor.send({ type: 'ACCESS.SUSPEND.FAILED' })
        this.lifecycle.onAccessError(error)
        throw error
      } finally {
        this.releaseTask = null
      }
    })()
    return this.releaseTask
  }
}

/** Recognizes click, change, or cancel events from an input type=file. */
function isFileInputEvent(event: Event): boolean {
  const target = event.composedPath()[0]
  return typeof target === 'object' && target !== null
    && 'type' in target && (target as { type?: unknown }).type === 'file'
}

/** Accepts only recognized handoff messages for this project. */
function readLockMessage(value: unknown): ProjectEditorLockMessage | null {
  if (typeof value !== 'object' || value === null) return null
  const message = value as Partial<ProjectEditorLockMessage>
  if (message.type !== 'request' && message.type !== 'force') return null
  if (typeof message.projectId !== 'string' || typeof message.senderId !== 'string') return null
  return { type: message.type, projectId: message.projectId, senderId: message.senderId }
}

import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { useCallback, useEffect, useInsertionEffect, useRef, useState, type RefObject } from 'react'
import { isDictationUnderway, type DictationSession } from './dictation-session-machine'
import { correctBeforeSend, sendWithoutCorrection } from './hands-free-correction'
import { dispatchDictationControl } from './dictation-control-events'
import {
  followDictationDraft,
  getDictationComposerTarget
} from '@/store/slices/dictation/dictation-composer-registry'
import {
  type DictationInsertionTarget,
  pressDictationTerminalEnter
} from './dictation-insertion-target'
import type { DictationKeptRecording } from './dictation-kept-recording'
import { getUtf8ByteLength } from '../../../../shared/text/utf8-byte-limits'

export type DictationQueuedSendKind = 'chat' | 'terminal'

type QueuedSend = (stillQueued: () => boolean) => void | Promise<void>

// A draft can remount in a new element, and an element can be reused for another draft.
function matchesComposer(
  target: Extract<DictationInsertionTarget, { kind: 'composer' }>,
  root: HTMLElement,
  scopeKey?: string
): boolean {
  return target.scopeKey ? target.scopeKey === scopeKey : target.root === root
}

type ComposerSendQueue = (
  root: HTMLElement,
  scopeKey: string | undefined,
  send: () => void,
  cancel: () => void
) => boolean
let composerSendQueue: ComposerSendQueue | null = null

function toastSendCanceled(): void {
  toast.message(
    translate(
      'auto.components.dictation.queued-send.canceled',
      'Send canceled because you left the draft. Your text is still saved as a draft.'
    )
  )
}

type WaitingSend<Intent> = {
  intent?: Intent
  scopeKey?: string
  sendUnshown?: (intent?: Intent) => Promise<boolean>
  /** Its words have landed, so the draft is complete and can go out without its composer. */
  landed?: boolean
}

/** The composer no longer shows the draft; only the pressed draft's own sender may send it. */
async function sendUnshownDraft<Intent>(send: WaitingSend<Intent>): Promise<void> {
  if (!(await send.sendUnshown?.(send.intent))) {
    toastSendCanceled()
  }
}

/**
 * A composer's Send: while it's being dictated into, it waits for the last words to land, get their
 * correction and render, then sends them too. `sendUnshown` sends this draft once the composer shows
 * another; false keeps it.
 */
export function useSendAfterDictation<Intent>(
  root: RefObject<HTMLElement | null>,
  sendMessage: (intent?: Intent) => void,
  scopeKey?: string,
  sendUnshown?: (intent?: Intent) => Promise<boolean>
): (intent?: Intent) => void {
  const [readyCount, setReadyCount] = useState(0)
  const waiting = useRef(new Set<WaitingSend<Intent>>())
  const ready = useRef<WaitingSend<Intent>[]>([])
  const unmounted = useRef(false)
  useInsertionEffect(() => {
    unmounted.current = false
    return () => {
      unmounted.current = true
      for (const send of waiting.current) {
        if (!send.landed) {
          waiting.current.delete(send)
          toastSendCanceled()
        }
      }
    }
  }, [])
  // Why insertion: a chat hidden by Activity still commits this render but runs no other effects until shown.
  useInsertionEffect(() => {
    // The send updates state, which an insertion effect may not.
    queueMicrotask(() => {
      for (const send of ready.current.splice(0)) {
        if (!waiting.current.delete(send)) {
          continue
        }
        if (send.scopeKey === scopeKey) {
          sendMessage(send.intent)
        } else {
          void sendUnshownDraft(send)
        }
      }
    })
  }, [readyCount, scopeKey, sendMessage])
  return (intent) => {
    // Pressed again while the correction runs: the message goes out as it is.
    if (sendWithoutCorrection(scopeKey)) {
      return
    }
    const send: WaitingSend<Intent> = { intent, scopeKey, sendUnshown }
    const release = (): void => {
      if (unmounted.current) {
        if (waiting.current.delete(send)) {
          void sendUnshownDraft(send)
        }
        return
      }
      ready.current.push(send)
      setReadyCount((count) => count + 1)
    }
    const landed = (): void => {
      if (!waiting.current.has(send)) {
        return
      }
      send.landed = true
      const correction = correctBeforeSend(scopeKey)
      if (correction) {
        void correction.then(release)
      } else {
        release()
      }
    }
    const cancel = (): void => {
      if (!send.landed) {
        waiting.current.delete(send)
      }
    }
    if (root.current && composerSendQueue?.(root.current, scopeKey, landed, cancel)) {
      waiting.current.add(send)
      return
    }
    const correction = correctBeforeSend(scopeKey)
    if (!correction) {
      sendMessage(intent)
      return
    }
    send.landed = true
    waiting.current.add(send)
    void correction.then(release)
  }
}

async function sendIfStillQueued(
  send: QueuedSend,
  landed: boolean,
  stillQueued: () => boolean
): Promise<void> {
  if (landed && stillQueued()) {
    await send(stillQueued)
  }
}

/** The composer handles its own Enter. Both chat and terminal sends wait for delivery. */
export function useDictationQueuedSend(
  sessionRef: RefObject<DictationSession>,
  keptRef: RefObject<DictationKeptRecording | null>,
  /** Every word said has landed, so a chat's Send goes out at once and dictation runs on. */
  sendsNow?: () => boolean
) {
  const queuedRef = useRef<{ run: number; send: QueuedSend; cancel?: () => void } | null>(null)
  const [queuedKind, setQueuedKind] = useState<DictationQueuedSendKind | null>(null)

  const queue = useCallback(
    (kind: DictationQueuedSendKind, send: QueuedSend, cancel?: () => void): boolean => {
      const { phase, run, sessionId } = sessionRef.current
      if (sessionId === null || !(isDictationUnderway(phase) || phase === 'stopping')) {
        return false
      }
      queuedRef.current?.cancel?.()
      queuedRef.current = { run, send, cancel }
      setQueuedKind(kind)
      dispatchDictationControl('stop')
      return true
    },
    [sessionRef]
  )

  useEffect(() => {
    composerSendQueue = (root, scopeKey, send, cancel) => {
      const kept = keptRef.current
      if (kept && !kept.target && sessionRef.current.sessionId !== null) {
        const composer = getDictationComposerTarget(root)
        if (composer && composer.scopeKey === scopeKey) {
          kept.target = { kind: 'composer', ...composer, root }
          followDictationDraft(kept.target)
        }
      }
      const target = kept?.target
      if (target?.kind !== 'composer') {
        return false
      }
      return matchesComposer(target, root, scopeKey) && !sendsNow?.() && queue('chat', send, cancel)
    }
    return () => {
      composerSendQueue = null
    }
  }, [keptRef, queue, sessionRef, sendsNow])

  const handleEnter = useCallback(
    ({ target: eventTarget }: KeyboardEvent): boolean => {
      const kept = keptRef.current
      const target = kept?.target
      // Only the pane's own terminal input: its search box and chat cover are portaled into the pane too.
      return (
        kept !== null &&
        target?.kind === 'terminal' &&
        eventTarget instanceof HTMLElement &&
        eventTarget.classList.contains('xterm-helper-textarea') &&
        eventTarget.closest('.pane[data-pane-id]') === target.pane &&
        queue('terminal', (stillQueued) =>
          // Runs after delivery settles, so the landed text is everything the pane must ingest first.
          pressDictationTerminalEnter(
            target,
            stillQueued,
            getUtf8ByteLength(kept.deliver.landedText())
          )
        )
      )
    },
    [keptRef, queue]
  )

  const clear = useCallback(() => {
    queuedRef.current?.cancel?.()
    queuedRef.current = null
    setQueuedKind(null)
  }, [])

  /** Runs this session's queued send once its words land, none if any went to the clipboard; the pill waits for it. */
  const release = useCallback(
    async (run: number, confirmed: boolean, allowSilence = false): Promise<void> => {
      const delivery = keptRef.current?.deliver
      if (!delivery || sessionRef.current.run !== run) {
        return
      }
      const landed = await delivery.settled()
      const queued = queuedRef.current
      if (queued?.run !== run) {
        return
      }
      // A cancel or failure while the words were landing drops the send.
      const stillQueued = (): boolean => sessionRef.current.run === run
      await sendIfStillQueued(
        queued.send,
        confirmed && landed && (allowSilence || !!delivery.landedText().trim()),
        stillQueued
      ).finally(() => {
        // A later session may have queued its own send meanwhile; leave that one alone.
        if (queuedRef.current === queued) {
          clear()
        }
      })
    },
    [keptRef, sessionRef, clear]
  )

  return { queuedKind, handleEnter, release, clear }
}

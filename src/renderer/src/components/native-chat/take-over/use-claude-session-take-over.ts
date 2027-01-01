import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { useConfirmationDialog } from '@/lib/confirmation/confirmation-dialog-context'
import {
  refreshRunningClaudeSessions,
  useRunningClaudeSessionOfChat
} from '@/runtime/claude-sessions/running-claude-sessions'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { RunningClaudeSession } from '#shared/rpc-contract/claude-sessions/claude-sessions-rpc-results'
import type { NativeChatComposerNotice } from '../composer/controls/native-chat-composer-notice'
import type { NativeChatStructuredComposerTransport } from '../composer/submit/native-chat-structured-composer-transport'
import type { NativeChatPaneFork } from '../messages/actions/use-native-chat-fork'
import type { NativeChatStructuredViewProps } from '../native-chat-view-types'

// The host waits up to 20 s for the process to end.
const END_TIMEOUT_MS = 30_000

/** The process outside of Orca that runs this chat's conversation, and why it blocks sending. */
export function useClaudeSessionOutside({
  sessionId,
  target
}: Pick<NativeChatStructuredViewProps, 'sessionId' | 'target'>): {
  session: RunningClaudeSession | undefined
  sendBlockedReason: string | null
} {
  const t = useTranslate()
  const environmentId = target.kind === 'environment' ? target.environmentId : null
  const session = useRunningClaudeSessionOfChat(environmentId, sessionId)
  useEffect(() => {
    if (environmentId) {
      refreshRunningClaudeSessions(environmentId)
    }
  }, [environmentId, sessionId])
  return {
    session,
    sendBlockedReason: session?.keepsContainer
      ? t(
          'components.native-chat.takeOver.keepsContainer',
          'Claude Code keeps the container running here, so it is not ended. You can continue as a copy.'
        )
      : null
  }
}

/** Ends the process outside of Orca before the first message goes out, so that only one writes. */
export function useClaudeSessionTakeOver(
  { target }: Pick<NativeChatStructuredViewProps, 'target'>,
  { session, sendBlockedReason }: ReturnType<typeof useClaudeSessionOutside>,
  transport: NativeChatStructuredComposerTransport,
  fork: NativeChatPaneFork | undefined
): { transport: NativeChatStructuredComposerTransport; notices: NativeChatComposerNotice[] } {
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  const latest = useRef({ session, transport })
  const endWait = useRef<((goOn: boolean) => void) | null>(null)
  const [phase, setPhase] = useState<'ending' | 'asking' | 'waiting' | null>(null)
  useLayoutEffect(() => {
    latest.current = { session, transport }
    if (phase === 'waiting' && (!session || (session.status === 'idle' && !session.background))) {
      endWait.current?.(true)
    }
  })
  useEffect(() => () => endWait.current?.(false), [])

  const end = useCallback(
    async (claudeSessionId: string, evenIfWorking: boolean) => {
      setPhase('ending')
      const { outcome } = await callRuntimeRpc(
        target,
        'claudeSessions.end',
        { sessionId: claudeSessionId, evenIfWorking },
        { timeoutMs: END_TIMEOUT_MS }
      )
      if (target.kind === 'environment') {
        refreshRunningClaudeSessions(target.environmentId)
      }
      return outcome
    },
    [target]
  )

  const askWhen = useCallback(async (): Promise<'now' | 'wait' | 'never'> => {
    setPhase('asking')
    let choice: 'wait' | 'never' = 'never'
    const status = latest.current.session?.status
    const now = await confirm({
      title:
        status === 'waiting'
          ? t('components.native-chat.takeOver.titleWaiting', 'Claude Code waits for an answer')
          : status === 'idle'
            ? t(
                'components.native-chat.takeOver.titleBackground',
                'Claude Code still works in the background'
              )
            : t('components.native-chat.takeOver.title', 'Claude Code is still working'),
      description: t(
        'components.native-chat.takeOver.question',
        'Taking over now ends its current work, with its sub-agents and background commands.'
      ),
      confirmLabel: t('components.native-chat.takeOver.now', 'Take over now'),
      cancelLabel: t('components.native-chat.takeOver.wait', 'Wait until it is idle'),
      confirmVariant: 'destructive',
      onCancelClicked: () => {
        choice = 'wait'
      }
    })
    return now ? 'now' : choice
  }, [confirm, t])

  const takeOver = useCallback(
    async (claudeSessionId: string): Promise<boolean> => {
      let when: Awaited<ReturnType<typeof askWhen>> | undefined
      let outcome = await end(claudeSessionId, false)
      while (outcome === 'working') {
        when ??= await askWhen()
        if (when === 'never') {
          return false
        }
        if (when === 'wait') {
          setPhase('waiting')
          const goOn = await new Promise<boolean>((resolve) => {
            endWait.current = resolve
          })
          if (!goOn) {
            return false
          }
        }
        outcome = await end(claudeSessionId, when === 'now')
      }
      if (outcome !== 'gone') {
        throw new Error(
          t('components.native-chat.takeOver.failed', 'Claude Code did not end.')
        )
      }
      return true
    },
    [askWhen, end, t]
  )

  const busy = useRef(false)
  const send = useCallback<NativeChatStructuredComposerTransport['send']>(
    async (...message) => {
      const { session: outside } = latest.current
      if (busy.current) {
        return false
      }
      busy.current = true
      try {
        if (outside && !(await takeOver(outside.sessionId))) {
          return false
        }
        return (await latest.current.transport.send(...message)) !== false
      } finally {
        busy.current = false
        setPhase(null)
      }
    },
    [takeOver]
  )
  const wrapped = useMemo(
    () =>
      (session || phase) && !sendBlockedReason
        ? {
            ...transport,
            send,
            sendOut: transport.sendOut || phase !== null,
            // The text stays in the box until Claude Code has ended, also over a reload.
            keepDraftUntilAccepted: true,
            userCallsOffSend: true
          }
        : transport,
    [phase, send, sendBlockedReason, session, transport]
  )

  const notices = useMemo((): NativeChatComposerNotice[] => {
    if (phase === 'waiting') {
      return [
        {
          key: 'claude-take-over',
          kind: 'host',
          tone: 'muted',
          text: t(
            'components.native-chat.takeOver.waiting',
            'Your message is sent as soon as Claude Code is idle.'
          ),
          action: {
            label: t('components.native-chat.takeOver.cancel', 'Cancel'),
            onClick: () => endWait.current?.(false)
          }
        }
      ]
    }
    if (!session && !phase) {
      return []
    }
    return [
      {
        key: 'claude-take-over',
        kind: 'host',
        tone: 'muted',
        text:
          sendBlockedReason ??
          (phase === 'ending'
            ? t('components.native-chat.takeOver.ending', 'Taking over from Claude Code…')
            : t(
                'components.native-chat.takeOver.runs',
                'Runs in Claude Code outside of Orca. Your next message takes it over.'
              )),
        ...(sendBlockedReason && fork
          ? {
              action: {
                label: t('components.native-chat.takeOver.copy', 'Continue as a copy'),
                disabled: fork.pendingItemId !== null,
                onClick: () => void fork.forkLatest()
              }
            }
          : {})
      }
    ]
  }, [fork, phase, sendBlockedReason, session, t])
  return { transport: wrapped, notices }
}

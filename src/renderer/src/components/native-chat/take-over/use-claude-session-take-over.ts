import { useEffect, useMemo } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import {
  refreshRunningClaudeSessions,
  useRunningClaudeSessionOfChat
} from '@/runtime/claude-sessions/running-claude-sessions'
import type { RunningClaudeSession } from '#shared/rpc-contract/claude-sessions/claude-sessions-rpc-results'
import type { NativeChatComposerNotice } from '../composer/controls/native-chat-composer-notice'
import type { NativeChatStructuredComposerTransport } from '../composer/submit/native-chat-structured-composer-transport'
import type { NativeChatPaneFork } from '../messages/actions/use-native-chat-fork'
import type { NativeChatStructuredViewProps } from '../native-chat-view-types'
import { claudeSessionEndedByItself, endClaudeSession } from './claude-session-idle-wait'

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

/** A message shows in the chat at once and goes out when Claude Code outside of Orca is idle; sending never ends its work. */
export function useClaudeSessionTakeOver(
  { target, sessionId }: Pick<NativeChatStructuredViewProps, 'target' | 'sessionId'>,
  { session, sendBlockedReason }: ReturnType<typeof useClaudeSessionOutside>,
  transport: NativeChatStructuredComposerTransport,
  fork: NativeChatPaneFork | undefined
): {
  transport: NativeChatStructuredComposerTransport
  notices: NativeChatComposerNotice[]
  stopOutside: (() => void) | undefined
} {
  const t = useTranslate()
  const takesOver = session !== undefined && !sendBlockedReason
  const claudeSessionId = takesOver ? session.sessionId : undefined
  const wrapped = useMemo((): NativeChatStructuredComposerTransport => {
    if (claudeSessionId === undefined) {
      return transport
    }
    return {
      ...transport,
      send: (text, attachments, request) =>
        transport.send(text, attachments, {
          ...request,
          prepareAttachments: async (input, isCurrent, controls) => {
            await claudeSessionEndedByItself(sessionId, target, claudeSessionId, controls)
            return request?.prepareAttachments
              ? request.prepareAttachments(input, isCurrent, controls)
              : input
          }
        })
    }
  }, [claudeSessionId, sessionId, target, transport])
  const works = takesOver && (session.status !== 'idle' || session.background)
  const stopOutside = useMemo(
    () =>
      works && claudeSessionId !== undefined
        ? () => void endClaudeSession(target, claudeSessionId, true).catch(() => undefined)
        : undefined,
    [claudeSessionId, target, works]
  )

  const notices = useMemo((): NativeChatComposerNotice[] => {
    if (!session) {
      return []
    }
    return [
      {
        key: 'claude-take-over',
        kind: 'host',
        tone: 'muted',
        text:
          sendBlockedReason ??
          (session.status === 'waiting'
            ? t(
                'components.native-chat.takeOver.waitsForAnswer',
                'Claude Code outside of Orca waits for an answer. Your message is sent after that.'
              )
            : t(
                'components.native-chat.takeOver.runs',
                'Runs in Claude Code outside of Orca. Your message is sent as soon as it is idle.'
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
  }, [fork, sendBlockedReason, session, t])
  return { transport: wrapped, notices, stopOutside }
}

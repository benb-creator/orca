import { normalizeAgentSessionConversationName } from '#shared/agent-session/conversation-naming/agent-session-conversation-name'
import type { StructuredAgentSessionHostDeps } from '../../../native-chat/agent-session-wire/host/structured-agent-session-host-types'

/** Names the chat as Claude Code names its session. The name last seen stays on the record, so each
 *  is taken only once and a name made in Orca since then stays. */
export async function adoptClaudeSessionName(
  {
    store,
    conversationNaming
  }: {
    store: Pick<StructuredAgentSessionHostDeps['store'], 'readOnly' | 'getRecord' | 'updateRecord'>
    conversationNaming?: Pick<
      NonNullable<StructuredAgentSessionHostDeps['conversationNaming']>,
      'setProviderName'
    >
  },
  sessionId: string,
  claudeSessionId: string,
  name: string
): Promise<void> {
  const title = normalizeAgentSessionConversationName(name)
  const seen = store.getRecord(sessionId)?.providerConversationTitle
  if (
    store.readOnly ||
    !conversationNaming ||
    !title ||
    (seen?.providerSessionId === claudeSessionId && seen.title === title)
  ) {
    return
  }
  await conversationNaming.setProviderName(sessionId, title, { mayBeUserRename: true })
  await store.updateRecord(sessionId, {
    kind: 'provider-title',
    title: { providerSessionId: claudeSessionId, title },
    provider: 'claude',
    now: Date.now()
  })
}

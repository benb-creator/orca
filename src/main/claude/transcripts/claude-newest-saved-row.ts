import { parseAgentJournalItemKey } from '#shared/agent-session/journal/agent-session-journal-item-key'
import type { AgentSessionJournal } from '../../native-chat/agent-session-journal/store/journal-store'

/** The newest transcript row that a chat holds of this conversation. */
export async function newestSavedClaudeRow(
  journal: AgentSessionJournal,
  providerSessionId: string,
  signal: AbortSignal
): Promise<string | undefined> {
  const { result } = await journal.history({ direction: 'tail' })
  signal.throwIfAborted()
  const items = result.ok ? result.page.items : []
  for (const { itemId, body } of items.toReversed()) {
    const key = parseAgentJournalItemKey(itemId)
    if (
      (body.kind === 'message' || body.kind === 'tool-call') &&
      key?.provider === 'claude' &&
      key.sessionId === providerSessionId
    ) {
      return key.uuid
    }
  }
  return undefined
}

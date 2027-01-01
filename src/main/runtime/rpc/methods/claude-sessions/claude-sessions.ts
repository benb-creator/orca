import {
  EndRunningClaudeSessionParams,
  RunningClaudeSessionsParams
} from '#shared/rpc-contract/claude-sessions/claude-sessions-params'
import type { RpcResultByMethod } from '#shared/rpc-contract/rpc-result-by-method'
import {
  endRunningClaudeSession,
  listRunningClaudeSessions
} from '../../../../claude/running-sessions/running-claude-sessions'
import { getStructuredAgentSessionHost } from '../../../../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { listStructuredProviderSessionOwnership } from '../../../../native-chat/agent-session-wire/host/structured-provider-session-ownership'
import { adoptClaudeSessionName } from '../../../agent-session/naming/claude-session-name-adoption'
import type { OrcaRuntimeService } from '../../../orca-runtime'
import { defineMethod } from '../../core'

type Chat = { sessionId: string; workspaceId: string }

/** The chats that hold these Claude conversations, by the conversation. */
async function chatsByClaudeSession(runtime: OrcaRuntimeService): Promise<Map<string, Chat>> {
  await runtime.parts.chatHost.ensureStructuredAgentSessionHost()
  const store = getStructuredAgentSessionHost()?.deps.store
  return new Map(
    listStructuredProviderSessionOwnership(store?.listConversations() ?? [])
      .filter(({ provider, role }) => provider === 'claude' && role === 'head')
      .map(({ providerSessionId, sessionId, workspaceId }) => [
        providerSessionId,
        { sessionId, workspaceId }
      ])
  )
}

/** The chats that showed a running session at the last listing. */
let followed: ReadonlySet<string> = new Set()

/** Reads on in their conversations, and a last time where the session ended since. */
function followRunningSessions(chats: readonly Chat[]): void {
  const running = new Set(chats.map(({ sessionId }) => sessionId))
  for (const sessionId of new Set([...followed, ...running])) {
    getStructuredAgentSessionHost()?.reads.followOutsideHistory(sessionId)
  }
  followed = running
}

/** Gives each chat the name that Claude Code shows for its running session. */
async function nameChats(
  running: readonly { sessionId: string; name: string | null }[],
  chats: ReadonlyMap<string, Chat>
): Promise<void> {
  const deps = getStructuredAgentSessionHost()?.deps
  for (const { sessionId, name } of running) {
    const chat = chats.get(sessionId)
    if (!deps || !chat || !name) {
      continue
    }
    await adoptClaudeSessionName(deps, chat.sessionId, sessionId, name).catch((error: unknown) =>
      deps.logger.warn('Taking the name of a Claude Code session failed', {
        scope: 'conversation-name',
        sessionId: chat.sessionId,
        error
      })
    )
  }
}

export const CLAUDE_SESSION_METHODS = [
  defineMethod({
    name: 'claudeSessions.running',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: RunningClaudeSessionsParams,
    handler: async (
      _params,
      { runtime }
    ): Promise<RpcResultByMethod['claudeSessions.running']> => {
      const running = await listRunningClaudeSessions()
      if (running.length === 0) {
        followRunningSessions([])
        return { sessions: [] }
      }
      const chats = await chatsByClaudeSession(runtime)
      followRunningSessions(running.flatMap(({ sessionId }) => chats.get(sessionId) ?? []))
      await nameChats(running, chats)
      return {
        sessions: running.map(({ pid: _pid, ...session }) => {
          const chat = chats.get(session.sessionId)
          return { ...session, ...(chat ? { chat } : {}) }
        })
      }
    }
  }),
  defineMethod({
    name: 'claudeSessions.end',
    permission: 'workspace',
    share: 'not-shared',
    callers: { phone: 'refused', teammate: 'refused' },
    params: EndRunningClaudeSessionParams,
    handler: async (params, { runtime }): Promise<RpcResultByMethod['claudeSessions.end']> => {
      const outcome = await endRunningClaudeSession(params.sessionId, params.evenIfWorking === true)
      const chat = (await chatsByClaudeSession(runtime)).get(params.sessionId)
      if (outcome === 'gone' && chat) {
        await getStructuredAgentSessionHost()?.reads.readOutsideHistory(chat.sessionId)
      }
      return { outcome }
    }
  })
]

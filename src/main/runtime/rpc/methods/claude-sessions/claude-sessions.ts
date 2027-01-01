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
        return { sessions: [] }
      }
      const chats = await chatsByClaudeSession(runtime)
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
    handler: async (params): Promise<RpcResultByMethod['claudeSessions.end']> => ({
      outcome: await endRunningClaudeSession(params.sessionId, params.evenIfWorking === true)
    })
  })
]

/** A Claude Code session that runs on the host outside of Orca. */
export type RunningClaudeSession = {
  sessionId: string
  name: string | null
  cwd: string
  status: 'working' | 'waiting' | 'idle'
  /** Its sub-agents or background commands go on, also while it is idle. */
  background: boolean
  startedAt: number
  /** Ending this process would stop the container. */
  keepsContainer: boolean
  /** The Orca chat that shows this conversation. */
  chat?: { sessionId: string; workspaceId: string }
}

/** `gone`: it no longer runs, so Orca may continue the conversation. */
export type EndRunningClaudeSessionOutcome = 'gone' | 'working' | 'keepsContainer' | 'stillRunning'

export type ClaudeSessionsRpcResults = {
  'claudeSessions.running': { sessions: RunningClaudeSession[] }
  'claudeSessions.end': { outcome: EndRunningClaudeSessionOutcome }
}

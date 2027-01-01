import { useState } from 'react'
import { AgentStateDot } from '@/components/agent/status/AgentStateDot'
import { ClaudeIcon } from '@/components/status-bar/accounts/provider-icons'
import { useTranslate } from '@/i18n/use-translate'
import { agentStateLabel } from '@/lib/agent-status/presentation/agent-state-label'
import { openRunningClaudeSession } from '@/runtime/claude-sessions/open-running-claude-session'
import { useRunningClaudeSessions } from '@/runtime/claude-sessions/running-claude-sessions'
import {
  EXECUTION_HOST_LABEL_FIELDS,
  selectExecutionHostDisplayLabel
} from '@/runtime/hosts/display/execution-host-display-label'
import { useAppStoreFields } from '@/store/use-app-store-keys'
import { toRuntimeExecutionHostId } from '#shared/execution-host/execution-host'
import { getRuntimePathBasename } from '#shared/file-access/cross-platform-path'
import type { RunningClaudeSession } from '#shared/rpc-contract/claude-sessions/claude-sessions-rpc-results'

/** The sessions that `claude --remote-control` and `claude remote-control` run on the hosts. */
export function RunningClaudeSessions(): React.JSX.Element {
  const hosts = useRunningClaudeSessions()
  return (
    <>
      {[...hosts].map(([environmentId, sessions]) => (
        <HostSessions key={environmentId} environmentId={environmentId} sessions={sessions} />
      ))}
    </>
  )
}

function HostSessions({
  environmentId,
  sessions
}: {
  environmentId: string
  sessions: readonly RunningClaudeSession[]
}): React.JSX.Element {
  const t = useTranslate()
  const host = useAppStoreFields(EXECUTION_HOST_LABEL_FIELDS, (state) =>
    selectExecutionHostDisplayLabel(state, toRuntimeExecutionHostId(environmentId))
  )
  return (
    <section className="flex flex-col">
      <h3 className="flex items-center gap-2 px-2 py-1.5 text-[13px] font-medium tracking-tight text-worktree-sidebar-foreground/60">
        <ClaudeIcon size={16} />
        <span className="min-w-0 flex-1 truncate">
          {t('sidebar.claudeSessions.title', 'Claude Code on {{host}}', { host })}
        </span>
      </h3>
      <ul className="scrollbar-sleek flex max-h-56 flex-col overflow-y-auto">
        {sessions.map((session) => (
          <li key={session.sessionId}>
            <SessionRow environmentId={environmentId} session={session} />
          </li>
        ))}
      </ul>
    </section>
  )
}

function SessionRow({
  environmentId,
  session
}: {
  environmentId: string
  session: RunningClaudeSession
}): React.JSX.Element {
  const t = useTranslate()
  const [opening, setOpening] = useState(false)
  const inBackground = session.status === 'idle' && session.background
  const name = session.name ?? getRuntimePathBasename(session.cwd, 'posix')
  return (
    <button
      type="button"
      data-workspace-board-dismiss=""
      disabled={opening}
      title={`${name}\n${session.cwd}`}
      onClick={() => {
        setOpening(true)
        void openRunningClaudeSession(environmentId, session).finally(() => setOpening(false))
      }}
      className="flex w-full items-center gap-2 rounded-md py-1 pr-2 pl-8 text-left text-[13px] tracking-tight text-worktree-sidebar-foreground transition-colors hover:bg-worktree-sidebar-foreground/8 disabled:opacity-60"
    >
      <AgentStateDot state={inBackground ? 'working' : session.status} title={null} />
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <span className="shrink-0 text-xs text-worktree-sidebar-foreground/60">
        {inBackground
          ? t('sidebar.claudeSessions.background', 'In the background')
          : agentStateLabel(session.status, t)}
      </span>
    </button>
  )
}

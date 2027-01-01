import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { openAiVaultSessionLazily } from '@/lib/agent-session/open/open-ai-vault-session-lazily'
import { resumeAiVaultSessionInNewChat } from '@/lib/agent-session/resume/history/ai-vault-session-resume-in-chat-launch'
import { aiVaultSessionCwdInWorkspace } from '@/components/right-sidebar/ai-vault/session-actions/ai-vault-session-resume-in-chat'
import { useAppStore } from '@/store/index'
import { appStoreActions } from '@/store/actions'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import {
  getWorktreeExecutionHostId,
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '#shared/execution-host/execution-host'
import { createNonSecureContextUuid } from '#shared/identifiers/non-secure-context-uuid'
import type { RunningClaudeSession } from '#shared/rpc-contract/claude-sessions/claude-sessions-rpc-results'

/** The innermost workspace on the host that holds the folder. */
function workspaceOfFolder(cwd: string, hostId: ExecutionHostId): string | undefined {
  const state = useAppStore.getState()
  return Object.entries(selectWorktreesByRepo(state))
    .flatMap(([repoId, worktrees]) => {
      const repo = state.repos.find(({ id }) => id === repoId)
      return worktrees.filter((worktree) => getWorktreeExecutionHostId(worktree, repo) === hostId)
    })
    .filter(({ path }) => aiVaultSessionCwdInWorkspace(cwd, path))
    .toSorted((a, b) => b.path.length - a.path.length)[0]?.id
}

async function addFolder(cwd: string, environmentId: string): Promise<void> {
  const host = { runtimeEnvironmentId: environmentId }
  let isPlainFolder = false
  let repo = await appStoreActions.addRepoPath(cwd, 'git', {
    ...host,
    onNonGitFolder: () => {
      isPlainFolder = true
    }
  })
  if (isPlainFolder) {
    repo = await appStoreActions.addRepoPath(cwd, 'folder', host)
  }
  if (repo) {
    const executionHostId = toRuntimeExecutionHostId(environmentId)
    await appStoreActions.fetchWorktrees(repo.id, { executionHostId })
  }
}

/** Shows the conversation in an Orca chat. The process that runs it stays as it is. */
export async function openRunningClaudeSession(
  environmentId: string,
  session: RunningClaudeSession
): Promise<void> {
  const executionHostId = toRuntimeExecutionHostId(environmentId)
  if (session.chat) {
    await openAiVaultSessionLazily({ structuredSession: session.chat, executionHostId })
    return
  }
  let workspaceId = workspaceOfFolder(session.cwd, executionHostId)
  if (!workspaceId) {
    await addFolder(session.cwd, environmentId)
    workspaceId = workspaceOfFolder(session.cwd, executionHostId)
  }
  if (!workspaceId) {
    toast.error(
      translate('sidebar.claudeSessions.noFolder', 'Could not open the folder {{folder}}.', {
        folder: session.cwd
      })
    )
    return
  }
  await resumeAiVaultSessionInNewChat(
    { executionHostId, sessionId: session.sessionId, prepared: true },
    'claude',
    workspaceId,
    createNonSecureContextUuid()
  )
}

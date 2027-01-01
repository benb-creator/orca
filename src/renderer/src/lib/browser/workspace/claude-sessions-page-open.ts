import { FLOATING_TERMINAL_WORKTREE_ID } from '#shared/workspace/identity/floating-workspace-id'
import { LOCAL_EXECUTION_HOST_ID } from '#shared/execution-host/execution-host'
import { useAppStore } from '@/store/index'
import type { AppState } from '@/store/types'
import { requestFloatingTerminalOpenMaximized } from '@/store/workspaces/floating/floating-workspace-open-intent'
import { revealFloatingWorkspacePanel } from '@/store/workspaces/floating/floating-workspace-panel-reveal'
import { selectFloatingWorkspacePanelVisible } from '@/store/workspaces/floating/floating-workspace-panel-selector'
import { activateBrowserWorkspaceTab } from './browser-workspace-tab-activation'
import { showBrowserOpenFailure } from './workspace-browser-open-failure-toast'

// Anthropic offers other apps no way to these sessions, so its own page lists, signs in and steers.
const CLAUDE_SESSIONS_URL = 'https://claude.ai/code'

type OpenPage = { workspaceId: string; pageId: string }

/** The page moves on to a session's own address, so the site names the tab, not the URL. */
function findOpenClaudePage(
  state: Pick<AppState, 'browserTabsByWorktree' | 'browserPagesByWorkspace'>
): OpenPage | null {
  const site = new URL(CLAUDE_SESSIONS_URL).origin
  for (const tab of state.browserTabsByWorktree[FLOATING_TERMINAL_WORKTREE_ID] ?? []) {
    const page = state.browserPagesByWorkspace[tab.id]?.find(
      ({ url }) => URL.canParse(url) && new URL(url).origin === site
    )
    if (page) {
      return { workspaceId: tab.id, pageId: page.id }
    }
  }
  return null
}

async function openNewClaudePage(): Promise<OpenPage | null> {
  const { openWorkspaceBrowserTabForLink } = await import('./workspace-browser-tab-open')
  const opened = await openWorkspaceBrowserTabForLink({
    workspaceId: FLOATING_TERMINAL_WORKTREE_ID,
    url: CLAUDE_SESSIONS_URL,
    intent: { kind: 'url' },
    focusOnCreate: false,
    linkContext: { linkIntent: null }
  })
  return opened.status === 'opened'
    ? { workspaceId: opened.result.browserWorkspaceId, pageId: opened.result.browserPageId }
    : null
}

/** Shows the Claude Code sessions of the user's account, in the cloud and on their machines. */
export async function openClaudeSessionsPage(): Promise<void> {
  try {
    const page = findOpenClaudePage(useAppStore.getState()) ?? (await openNewClaudePage())
    if (!page) {
      showBrowserOpenFailure(null)
      return
    }
    const state = useAppStore.getState()
    if (!selectFloatingWorkspacePanelVisible(state)) {
      requestFloatingTerminalOpenMaximized()
    }
    if (
      revealFloatingWorkspacePanel(state, { openForWindow: state.openFloatingWorkspaceForWindow })
    ) {
      activateBrowserWorkspaceTab({
        worktreeId: FLOATING_TERMINAL_WORKTREE_ID,
        executionHostId: LOCAL_EXECUTION_HOST_ID,
        ...page
      })
    }
  } catch (error) {
    showBrowserOpenFailure(error)
  }
}

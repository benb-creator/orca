import { ClaudeIcon } from '@/components/status-bar/accounts/provider-icons'
import { useTranslate } from '@/i18n/use-translate'
import { openClaudeSessionsPage } from '@/lib/browser/workspace/claude-sessions-page-open'

export function ClaudeSessionsNavButton(): React.JSX.Element {
  const t = useTranslate()
  return (
    <button
      type="button"
      data-workspace-board-dismiss=""
      onClick={() => void openClaudeSessionsPage()}
      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] font-medium tracking-tight text-worktree-sidebar-foreground/60 transition-colors hover:bg-worktree-sidebar-foreground/8"
    >
      <ClaudeIcon size={16} />
      <span className="flex-1">{t('sidebar.claudeSessions', 'Claude Code sessions')}</span>
    </button>
  )
}

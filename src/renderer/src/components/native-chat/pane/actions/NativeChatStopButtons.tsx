import { Square } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'

/** The chat's only way to stop its agent. It stays in place, disabled while nothing runs. */
export function NativeChatStopButtons({
  onStop,
  onStopAll,
  stopping = false
}: {
  /** Ends this chat's turn. Absent while none runs. */
  onStop?: () => void
  /** Ends this chat's turn and every subagent, background command and worker it started. */
  onStopAll?: () => void
  /** A press is on its way to the host. */
  stopping?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const label = t('components.native-chat.stopButtons.menu', 'Stop…')
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="pane-title"
          size="icon-xs"
          aria-label={label}
          title={label}
          disabled={stopping || (!onStop && !onStopAll)}
          className="enabled:text-destructive enabled:hover:text-destructive"
        >
          <Square className="fill-current" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem disabled={!onStop} onSelect={onStop}>
          {t('components.native-chat.stopButtons.chat', 'Stop this chat')}
        </DropdownMenuItem>
        {onStopAll ? (
          <DropdownMenuItem variant="destructive" onSelect={onStopAll}>
            {t('components.native-chat.stopButtons.all', 'Stop this chat and its subagents')}
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

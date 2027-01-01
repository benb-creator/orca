import { Square } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'

/** The chat's emergency stops, at its top and far from Send. They show only while something runs. */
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
}): React.JSX.Element | null {
  const t = useTranslate()
  if (!onStop && !onStopAll) {
    return null
  }
  // A press leaves the caret in the message box.
  const keepFocus = (event: React.MouseEvent): void => event.preventDefault()
  return (
    <div className="absolute top-9 left-3 z-20 flex flex-col items-start gap-1.5">
      {onStop ? (
        <Button
          type="button"
          variant="outline"
          size="xs"
          className="text-destructive hover:text-destructive"
          data-native-chat-critical-action="stop"
          disabled={stopping}
          onMouseDown={keepFocus}
          onClick={onStop}
        >
          <Square className="fill-current" />
          {t('components.native-chat.stopButtons.chat', 'Stop this chat')}
        </Button>
      ) : null}
      {onStopAll ? (
        <Button
          type="button"
          variant="destructive"
          size="xs"
          data-native-chat-critical-action="stop-all"
          disabled={stopping}
          onMouseDown={keepFocus}
          onClick={onStopAll}
        >
          <Square className="fill-current" />
          {t('components.native-chat.stopButtons.all', 'Stop this chat and its subagents')}
        </Button>
      ) : null}
    </div>
  )
}

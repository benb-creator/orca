import { Mic } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { useOptionalShortcutLabel } from '@/lib/keyboard/useShortcutLabel'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import type { NativeChatVoiceInput } from '../editor/use-native-chat-dictation'

/** Filled while listening, pulsing while words are on their way, hollow while paused. */
function VoiceInputDot({ paused }: { paused: boolean }): React.JSX.Element {
  const hearing = useAppStoreKey(
    'liveText',
    ({ speechPending, tentative }) => speechPending || tentative.trim() !== ''
  )
  return (
    <span
      aria-hidden
      className={cn(
        'absolute top-1 right-1 size-1.5 rounded-full',
        paused ? 'border border-current' : 'bg-status-success',
        !paused && hearing && 'animate-pulse motion-reduce:animate-none'
      )}
    />
  )
}

/** The composer's mic: a tap toggles dictation, or in hold mode it records while pressed. In a chat it is a lasting switch. */
export function NativeChatDictationButton({
  voiceInput,
  disabled,
  isDictating,
  isHoldMode,
  onToggle,
  onHoldStart,
  onHoldEnd,
  compact = false
}: {
  voiceInput?: NativeChatVoiceInput
  disabled: boolean
  isDictating: boolean
  isHoldMode: boolean
  onToggle: () => void
  onHoldStart: () => void
  onHoldEnd: () => void
  /** Compact 24px button for inline fields such as Needs-you "Other…" rows. */
  compact?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const label =
    voiceInput === 'on'
      ? t('components.native-chat.composer.voiceInputOn', 'Voice input is on: just talk')
      : voiceInput === 'paused'
        ? t('components.native-chat.composer.voiceInputPaused', 'Voice input is paused')
        : voiceInput === 'off'
          ? t('components.native-chat.composer.voiceInputOff', 'Turn on voice input')
          : isDictating
            ? t('components.native-chat.composer.stopDictation', 'Stop dictation')
            : t('components.native-chat.composer.startDictation', 'Start voice input')
  const filled = voiceInput ? voiceInput !== 'off' : isDictating
  const shortcut = useOptionalShortcutLabel('voice.dictation')
  const holds = isHoldMode && !disabled
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant={compact && !isDictating ? 'ghost-muted' : 'chat-ghost'}
          size={compact ? 'icon-xs' : 'icon-sm'}
          aria-label={label}
          aria-pressed={voiceInput ? voiceInput !== 'off' : undefined}
          disabled={disabled}
          onClick={isHoldMode ? undefined : onToggle}
          onPointerDown={(event) => {
            if (!holds) {
              return
            }
            event.preventDefault()
            onHoldStart()
          }}
          onPointerUp={() => {
            if (holds) {
              onHoldEnd()
            }
          }}
          onPointerCancel={() => {
            if (holds) {
              onHoldEnd()
            }
          }}
          onPointerLeave={(event) => {
            if (holds && event.buttons === 1) {
              onHoldEnd()
            }
          }}
          className={cn('relative', compact ? 'pointer-coarse:size-8' : 'pointer-coarse:size-11')}
        >
          {/* The filled capsule reads as on by shape, without a background that competes with Send. */}
          <Mic
            aria-hidden
            className={cn(
              compact ? 'size-3.5' : 'size-4',
              filled && '[&>rect]:fill-current',
              filled && voiceInput !== 'paused' && 'text-foreground'
            )}
          />
          {voiceInput === 'on' || voiceInput === 'paused' ? (
            <VoiceInputDot paused={voiceInput === 'paused'} />
          ) : null}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        {label}
        {shortcut ? <span className="ml-2 opacity-60">{shortcut}</span> : null}
      </TooltipContent>
    </Tooltip>
  )
}

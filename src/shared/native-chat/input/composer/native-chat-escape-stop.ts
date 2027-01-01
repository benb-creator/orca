/** What pressing Escape in the chat composer does while a turn is running. */
export type NativeChatEscapeStopBehavior = 'stop' | 'confirm' | 'ignore'

/** How long the first Escape waits for the second. */
export const NATIVE_CHAT_ESCAPE_CONFIRM_MS = 2_000

/** Absent or unknown means `ignore`: only the chat's Stop button ends a turn. */
export function nativeChatEscapeStopBehavior(
  settings: { readonly nativeChatEscapeToStop?: unknown } | null | undefined
): NativeChatEscapeStopBehavior {
  const value = settings?.nativeChatEscapeToStop
  return value === 'stop' || value === 'confirm' ? value : 'ignore'
}

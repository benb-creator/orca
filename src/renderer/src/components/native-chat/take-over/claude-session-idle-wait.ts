import { refreshRunningClaudeSessions } from '@/runtime/claude-sessions/running-claude-sessions'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'

// The host waits up to 20 s for the process to end.
const END_TIMEOUT_MS = 30_000
const ASK_AGAIN_MS = 3_000

type Wait = { messages: number; ended: Promise<void> }
const waits = new Map<string, Wait>()

/** Messages of this chat wait for the Claude Code outside of Orca. */
export function isWaitingForClaudeSession(chatSessionId: string): boolean {
  return (waits.get(chatSessionId)?.messages ?? 0) > 0
}

/** Ends the process if it is idle, or in any case with `evenIfWorking`. */
export async function endClaudeSession(
  target: RuntimeClientTarget,
  claudeSessionId: string,
  evenIfWorking: boolean
): Promise<boolean> {
  const { outcome } = await callRuntimeRpc(
    target,
    'claudeSessions.end',
    { sessionId: claudeSessionId, evenIfWorking },
    { timeoutMs: END_TIMEOUT_MS }
  )
  if (outcome === 'gone' && target.kind === 'environment') {
    refreshRunningClaudeSessions(target.environmentId)
  }
  return outcome === 'gone'
}

async function endOnceIdle(
  wait: Wait,
  target: RuntimeClientTarget,
  claudeSessionId: string
): Promise<void> {
  // Without a message left to send, the process goes on undisturbed.
  while (wait.messages > 0) {
    // An unreachable host is asked again: only its word says that nothing else writes here.
    if (await endClaudeSession(target, claudeSessionId, false).catch(() => false)) {
      return
    }
    await new Promise((resolve) => setTimeout(resolve, ASK_AGAIN_MS))
  }
}

/** Resolves once Claude Code has finished its work by itself and has ended, so Orca may go on. */
export async function claudeSessionEndedByItself(
  chatSessionId: string,
  target: RuntimeClientTarget,
  claudeSessionId: string,
  controls: { onProgress?: () => void; signal?: AbortSignal } = {}
): Promise<void> {
  let wait = waits.get(chatSessionId)
  if (wait) {
    wait.messages++
  } else {
    const started: Wait = { messages: 1, ended: Promise.resolve() }
    wait = started
    waits.set(chatSessionId, started)
    started.ended = endOnceIdle(started, target, claudeSessionId).finally(() =>
      waits.delete(chatSessionId)
    )
  }
  const leave = (): void => {
    wait.messages--
  }
  controls.signal?.addEventListener('abort', leave, { once: true })
  // The sender takes a long silence for a stalled upload.
  const alive = setInterval(() => controls.onProgress?.(), ASK_AGAIN_MS)
  try {
    await wait.ended
  } finally {
    clearInterval(alive)
    controls.signal?.removeEventListener('abort', leave)
  }
}

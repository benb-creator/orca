import { useCallback, useSyncExternalStore } from 'react'
import { readRuntimeStatuses } from '@/store/slices/runtime-status/views/runtime-status-owner'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { runtimeHostContactForEntry } from '#shared/remote-runtime/host-status/runtime-host-contact'
import type { RunningClaudeSession } from '#shared/rpc-contract/claude-sessions/claude-sessions-rpc-results'

const POLL_MS = 3_000
const CALL_TIMEOUT_MS = 10_000

export type RunningClaudeSessionsByHost = ReadonlyMap<string, readonly RunningClaudeSession[]>

const NONE: RunningClaudeSessionsByHost = new Map()
let running = NONE
let timer: ReturnType<typeof setInterval> | undefined
const listeners = new Set<() => void>()
const asking = new Set<string>()

function publish(environmentId: string, sessions: readonly RunningClaudeSession[]): void {
  if (JSON.stringify(running.get(environmentId) ?? []) === JSON.stringify(sessions)) {
    return
  }
  const next = new Map(running)
  if (sessions.length > 0) {
    next.set(environmentId, sessions)
  } else {
    next.delete(environmentId)
  }
  running = next
  listeners.forEach((listener) => listener())
}

async function readHost(environmentId: string): Promise<void> {
  if (asking.has(environmentId)) {
    return
  }
  asking.add(environmentId)
  try {
    const { sessions } = await callRuntimeRpc(
      { kind: 'environment', environmentId },
      'claudeSessions.running',
      {},
      { timeoutMs: CALL_TIMEOUT_MS, background: true }
    )
    publish(
      environmentId,
      sessions.toSorted((a, b) => b.startedAt - a.startedAt)
    )
  } catch {
    // An older server has no such list, and one that does not answer shows that elsewhere.
    publish(environmentId, [])
  } finally {
    asking.delete(environmentId)
  }
}

function readAllHosts(): void {
  const live = new Set<string>()
  for (const [environmentId, entry] of readRuntimeStatuses()) {
    if (runtimeHostContactForEntry(entry).verdict === 'live') {
      live.add(environmentId)
      void readHost(environmentId)
    }
  }
  for (const environmentId of running.keys()) {
    if (!live.has(environmentId)) {
      publish(environmentId, [])
    }
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  if (!timer) {
    timer = setInterval(readAllHosts, POLL_MS)
    readAllHosts()
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) {
      clearInterval(timer)
      timer = undefined
    }
  }
}

/** The Claude Code sessions that run outside of Orca, by the host they run on. */
export function useRunningClaudeSessions(): RunningClaudeSessionsByHost {
  return useSyncExternalStore(subscribe, () => running)
}

/** The process outside of Orca that has this chat's conversation open. */
export function useRunningClaudeSessionOfChat(
  environmentId: string | null,
  chatSessionId: string
): RunningClaudeSession | undefined {
  const read = useCallback(
    () =>
      environmentId === null
        ? undefined
        : running.get(environmentId)?.find((session) => session.chat?.sessionId === chatSessionId),
    [chatSessionId, environmentId]
  )
  return useSyncExternalStore(environmentId === null ? never : subscribe, read)
}

function never(): () => void {
  return () => {}
}

/** Asks once more at once, e.g. after a session was taken over. */
export function refreshRunningClaudeSessions(environmentId: string): void {
  void readHost(environmentId)
}

// @vitest-environment happy-dom
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store/index'
import type { NativeChatHostCommandTerminal } from './native-chat-host-command-terminal'
import { useNativeChatTerminalSignIn } from './native-chat-terminal-sign-in'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

function showTabs(...ids: string[]): void {
  useAppStore.setState({
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the ids are read.
    tabsByWorktree: { work: ids.map((id) => ({ id })) } as never
  })
}

it('sends what waited for a login once the login closed its terminal', async () => {
  const onSignedIn = vi.fn()
  let line: string | undefined
  const terminal: NativeChatHostCommandTerminal = {
    opening: false,
    open: async (_command, _readEnv, waits) => {
      line = waits?.line
      showTabs('chat', 'login')
      waits?.onOpened({ tabId: 'login', createdAt: Date.now() })
      return true
    }
  }
  const input = {
    agent: 'claude',
    sessionId: 'session',
    target: { kind: 'environment', environmentId: 'server' } as const,
    worktreeId: 'work',
    failure: null,
    onSignedIn
  }
  const { result } = renderHook(() =>
    useNativeChatTerminalSignIn(input, 1, terminal, 'posix', 'claude auth login', null)
  )

  await act(async () => result.current?.signIn())
  act(() => void vi.advanceTimersByTime(60_000))
  expect(line).toBe('claude auth login && exit')
  expect(onSignedIn).not.toHaveBeenCalled()

  showTabs('chat')
  act(() => void vi.advanceTimersByTime(5_000))
  expect(onSignedIn).toHaveBeenCalledTimes(1)
  expect(result.current?.signedIn).toBe(true)
})

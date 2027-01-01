import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { setTimeout as delay } from 'node:timers/promises'
import { z } from 'zod'
import { agentSessionRefusalError } from '#shared/agent-session/failures/agent-session-wire-refusals'
import type {
  EndRunningClaudeSessionOutcome,
  RunningClaudeSession
} from '#shared/rpc-contract/claude-sessions/claude-sessions-rpc-results'
import { resolveClaudeCommandAsync } from '../../codex-cli/command'
import { runsInContainer } from '../../containers/container-only'
import { hasBackgroundWork } from './background-work'
import { readClaudeSessionName } from './claude-session-name'
import { keepsContainerRunning } from './container-main-process'
import { isOrcaChild, isProcessRunning, readProcessChain } from './process-chain'

const execFileAsync = promisify(execFile)
const LIST_TIMEOUT_MS = 5_000
const END_TIMEOUT_MS = 20_000
const END_POLL_MS = 100

const ListedSession = z.object({
  pid: z.number().int().positive(),
  cwd: z.string(),
  sessionId: z.string(),
  status: z.string().optional(),
  startedAt: z.number().optional()
})

type RunningSession = RunningClaudeSession & { pid: number }

let lastListed: ReadonlySet<string> = new Set()

function sessionStatus(status: string | undefined): RunningClaudeSession['status'] {
  return status === 'idle' || status === 'waiting' ? status : 'working'
}

async function listProcesses(): Promise<z.infer<typeof ListedSession>[]> {
  const { stdout } = await execFileAsync(
    await resolveClaudeCommandAsync(),
    ['agents', '--json'],
    { timeout: LIST_TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024 }
  )
  const listed: unknown = JSON.parse(stdout)
  return Array.isArray(listed)
    ? listed.flatMap((entry) => {
        const session = ListedSession.safeParse(entry)
        return session.success ? [session.data] : []
      })
    : []
}

/** The sessions of `claude`, `claude --remote-control` and `claude remote-control` on this host. */
export async function listRunningClaudeSessions(): Promise<RunningSession[]> {
  if (!runsInContainer() || process.platform === 'win32') {
    return []
  }
  // A Claude Code that is missing or too old to list its sessions has none to show.
  const listed = await listProcesses().catch(() => [])
  const sessions = await Promise.all(
    listed.map(async ({ pid, cwd, sessionId, status, startedAt }) => {
      const chain = await readProcessChain(pid)
      if (chain.length === 0 || (await isOrcaChild(chain))) {
        return []
      }
      return [
        {
          pid,
          sessionId,
          cwd,
          name: await readClaudeSessionName(pid, sessionId),
          status: sessionStatus(status),
          background: await hasBackgroundWork(pid, sessionId, cwd).catch(() => false),
          startedAt: startedAt ?? 0,
          keepsContainer: keepsContainerRunning(chain)
        }
      ]
    })
  )
  const running = sessions.flat()
  lastListed = new Set(running.map(({ sessionId }) => sessionId))
  return running
}

/** Whether the session ran outside of Orca when the sessions were last listed. */
export const ranClaudeSessionWhenListed = (sessionId: string): boolean => lastListed.has(sessionId)

/** Two processes on one conversation lose messages, so a chat waits for the other one's end. */
export async function assertClaudeSessionNotRunning(sessionId: string): Promise<void> {
  if ((await listRunningClaudeSessions()).some((session) => session.sessionId === sessionId)) {
    throw agentSessionRefusalError('agent_session_conflict', { reason: 'conversationHeldElsewhere' })
  }
}

/** Ends the session's process, so that Orca can continue its conversation. */
export async function endRunningClaudeSession(
  sessionId: string,
  evenIfWorking: boolean
): Promise<EndRunningClaudeSessionOutcome> {
  const running = (await listRunningClaudeSessions()).filter(
    (session) => session.sessionId === sessionId
  )
  if (running.some((session) => session.keepsContainer)) {
    return 'keepsContainer'
  }
  if (!evenIfWorking && running.some((session) => session.status !== 'idle' || session.background)) {
    return 'working'
  }
  for (const { pid } of running) {
    process.kill(pid, 'SIGTERM')
  }
  const deadline = Date.now() + END_TIMEOUT_MS
  for (const { pid } of running) {
    while (await isProcessRunning(pid)) {
      if (Date.now() > deadline) {
        return 'stillRunning'
      }
      await delay(END_POLL_MS)
    }
  }
  return 'gone'
}

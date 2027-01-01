import { readdir, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { resolveSessionFilePath } from '../../native-chat/session-file-resolver'
import { defaultClaudeConfigDir } from '../structured/launch/claude-config-dir-pin'
import { isShell } from './container-main-process'
import { readChildren } from './process-chain'

// A sub-agent writes nothing while it thinks.
const AGENT_QUIET_MS = 5 * 60_000

async function hasBusySubAgent(sessionId: string, cwd: string): Promise<boolean> {
  const transcript = await resolveSessionFilePath('claude', sessionId, {
    claudeProjectsDir: join(defaultClaudeConfigDir(), 'projects'),
    cwd
  })
  if (!transcript) {
    return false
  }
  const folder = join(dirname(transcript), sessionId, 'subagents')
  const names = await readdir(folder, { recursive: true }).catch((): string[] => [])
  const written = await Promise.all(
    names
      .filter((name) => name.endsWith('.jsonl'))
      .map((name) => stat(join(folder, name)).then(({ mtimeMs }) => mtimeMs, () => 0))
  )
  return written.some((time) => Date.now() - time < AGENT_QUIET_MS)
}

/** Claude Code calls a session idle also while its sub-agents and background commands go on. */
export async function hasBackgroundWork(
  pid: number,
  sessionId: string,
  cwd: string
): Promise<boolean> {
  // Claude Code starts each command in a shell of its own.
  return (await readChildren(pid)).some(isShell) || (await hasBusySubAgent(sessionId, cwd))
}

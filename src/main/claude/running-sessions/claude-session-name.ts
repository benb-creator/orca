import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { defaultClaudeConfigDir } from '../structured/launch/claude-config-dir-pin'

const SessionFile = z.object({ sessionId: z.string(), name: z.string(), nameSource: z.string() })

/** The name Claude Code shows for a running session; null while it has only one made from the folder. */
export async function readClaudeSessionName(
  pid: number,
  sessionId: string,
  claudeConfigDir = defaultClaudeConfigDir()
): Promise<string | null> {
  try {
    const path = join(claudeConfigDir, 'sessions', `${pid}.json`)
    const session = SessionFile.parse(JSON.parse(await readFile(path, 'utf8')))
    // An ended process with the same id can have left its file behind.
    return session.sessionId === sessionId && session.nameSource !== 'derived'
      ? session.name.trim() || null
      : null
  } catch {
    return null
  }
}

import { open } from 'node:fs/promises'
import type { AgentChatPermissionMode } from '#shared/agent-launch/permissions/agent-chat-permission-mode'
import { claudeRecord } from '../structured/journal/claude-structured-item-translation'

const TAIL_BYTES = 4 * 1024 * 1024

const MODES: Readonly<Record<string, AgentChatPermissionMode>> = {
  default: 'ask',
  acceptEdits: 'accept-edits',
  auto: 'auto',
  bypassPermissions: 'full-access'
}

/** The permission mode a conversation last ran in, from the newest rows of its transcript. */
export async function lastClaudePermissionMode(
  transcriptPath: string
): Promise<AgentChatPermissionMode | undefined> {
  const file = await open(transcriptPath, 'r')
  try {
    const { size } = await file.stat()
    const start = Math.max(0, size - TAIL_BYTES)
    const { buffer, bytesRead } = await file.read(Buffer.alloc(size - start), 0, size - start, start)
    const lines = buffer.toString('utf8', 0, bytesRead).split('\n')
    for (const line of lines.toReversed()) {
      const mode = line.includes('"permissionMode"') && permissionModeOf(line)
      if (mode) {
        return MODES[mode]
      }
    }
    return undefined
  } finally {
    await file.close()
  }
}

function permissionModeOf(line: string): string | undefined {
  try {
    const mode = claudeRecord(JSON.parse(line))?.permissionMode
    return typeof mode === 'string' ? mode : undefined
  } catch {
    // The first line of the tail is cut, and the last may still be written.
    return undefined
  }
}

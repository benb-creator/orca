import { z } from 'zod'

export const RunningClaudeSessionsParams = z.object({})
export const EndRunningClaudeSessionParams = z.object({
  sessionId: z.string().min(1).max(200),
  evenIfWorking: z.boolean().optional()
})

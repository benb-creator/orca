import type { StructuredAgentSessionMutationContext } from './structured-agent-session-mutation-context'
import type { AgentSessionTurnContext } from './structured-agent-session-turns'

/** Ending the agent's process would end its subagents and background commands with it. */
export async function stopSparesSubagents(
  context: StructuredAgentSessionMutationContext,
  ctx: AgentSessionTurnContext
): Promise<boolean> {
  const running =
    context.readChildWork(ctx.sessionId)?.some((child) => child.membership !== 'settled') ||
    context.childWorkIncomplete(ctx.sessionId)
  return (
    running &&
    // Why: an active goal restarts the stopped work when a spared subagent wakes the agent.
    (await ctx.journal.reads.threadGoalSource()).goal?.status !== 'active'
  )
}

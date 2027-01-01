import { mapWithConcurrency } from '#shared/concurrency/map-with-concurrency'
import type { OrcaRuntimeService } from '../../../../orca-runtime'
import { workerDockSourceOfSession } from '../../../../orchestration/dock/worker-dock-source'
import { WORKER_SETTLED_STATES } from '../../../../orchestration/terminal-authority/release/worker-terminal-ownership'
import { stopWorkerAndHelpers } from './worker-stop'

/** Stops every running worker a chat started. One that could not be stopped stays listed in the chat's dock. */
export async function stopChatWorkers(
  runtime: OrcaRuntimeService,
  sessionId: string
): Promise<void> {
  const db = runtime.parts.orchestration.getOrchestrationDb()
  const running = db.db
    .prepare(
      `SELECT dispatch_id FROM worker_dock_facts
       WHERE source = ? AND state NOT IN (SELECT value FROM json_each(?))`
    )
    .all(workerDockSourceOfSession(sessionId), JSON.stringify(WORKER_SETTLED_STATES))
  await mapWithConcurrency(running, 8, async ({ dispatch_id }) => {
    try {
      await stopWorkerAndHelpers(runtime, String(dispatch_id), undefined)
    } catch (error) {
      console.warn('[orchestration] stopping a worker with its chat failed', error)
    }
  })
}

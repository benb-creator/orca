import { useWorkerDockFeed } from '@/runtime/native-chat/orchestration/worker-dock-feed'
import type { StructuredSessionBackgroundTasksView } from '#shared/agent-session/view/structured-session-background-tasks-view'
import type { WorkerDockSnapshot } from '#shared/orchestration/dock/worker-dock'
import type { RuntimeClientTarget } from '#shared/remote-runtime/host-catalog/runtime-client-target'
import { NativeChatStopButtons } from './NativeChatStopButtons'

const RUNNING_WORKER_STATES: ReadonlySet<WorkerDockSnapshot['identities'][number]['state']> =
  new Set(['starting', 'running', 'waiting', 'stopping', 'needs-you', 'idle'])

export function NativeChatStructuredStopButtons({
  pane,
  controller,
  stopControls,
  stopOutside
}: {
  pane: { target: RuntimeClientTarget; sessionId: string; isVisible: boolean }
  controller: {
    backgroundTasks: StructuredSessionBackgroundTasksView
    stopAll: () => Promise<unknown>
    stopPressed: boolean
  }
  stopControls: { onStop: (() => void) | undefined }
  /** Ends the Claude Code outside of Orca that works in this chat. */
  stopOutside: (() => void) | undefined
}): React.JSX.Element {
  const { backgroundTasks, stopAll, stopPressed } = controller
  const workers = useWorkerDockFeed(
    pane.target,
    pane.sessionId,
    pane.isVisible,
    backgroundTasks.workerDock,
    false
  )
  const subagentsRun =
    backgroundTasks.holdsWork ||
    workers.snapshot?.identities.some((worker) => RUNNING_WORKER_STATES.has(worker.state))
  return (
    <NativeChatStopButtons
      onStop={stopControls.onStop}
      onStopAll={
        stopOutside ??
        (stopControls.onStop || subagentsRun ? () => void stopAll() : undefined)
      }
      stopping={stopPressed}
    />
  )
}

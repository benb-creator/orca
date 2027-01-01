import { useAppStore } from '@/store/index'
import { unwrapRuntimeRpcResult } from '@/runtime/rpc/calls/runtime-rpc-result'
import { connectSshHost } from '@/ssh/connect-ssh-host'
import type { RuntimeStatus } from '#shared/remote-runtime/session-graph/runtime-session-contracts'
import type { NeedsSetupProjectHostOption } from '../../../lib/workspace/creation/project-host-setup-options'
import { toastServerConnectFailure } from './new-workspace-composer-host-connect-failure'

/** Connects the host behind a Run on row; a failure says so in a toast. */
export async function connectRunTargetHost(option: NeedsSetupProjectHostOption): Promise<void> {
  const action = option.connectAction
  if (!action) {
    return
  }
  if (action.kind === 'ssh') {
    await connectSshHost(action.targetId)
    return
  }
  try {
    // Why: only an explicit connect lifts the sign-in gate, so a password host can prompt.
    const response = await window.api.runtimeEnvironments.connect({
      selector: action.environmentId,
      timeoutMs: 15_000
    })
    unwrapRuntimeRpcResult<RuntimeStatus>(response)
    await useAppStore.getState().readRuntimeHostStatusSnapshots()
  } catch (error) {
    await useAppStore.getState().readRuntimeHostStatusSnapshots()
    toastServerConnectFailure(error)
  }
}

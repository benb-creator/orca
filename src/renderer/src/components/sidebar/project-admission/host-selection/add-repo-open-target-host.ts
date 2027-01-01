import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '#shared/execution-host/execution-host'
import { offersLocalHost } from '#shared/containers/local-host-offer'
import type { SidebarHostOption } from '../../worktree-list/controls/sidebar-host-options'
import { canConnectAddRepoHost, canSelectAddRepoHost } from './add-repo-host-availability'

/**
 * The host Add project opens on: the host it was opened for, then the contextual host, then the
 * Windows runtime's default WSL host, then the focused host, then this computer (or the paired web runtime).
 * A desktop has no work of its own on this computer: its first machine stands there instead.
 */
export function addRepoOpenTargetHostId({
  preferredHost,
  defaultHost,
  defaultWslHost,
  focusedHost,
  pairedWebRuntimeHost,
  selectableHosts,
  isWebClient
}: {
  preferredHost: SidebarHostOption | undefined
  defaultHost: SidebarHostOption | undefined
  defaultWslHost: SidebarHostOption | undefined
  focusedHost: SidebarHostOption | undefined
  pairedWebRuntimeHost: SidebarHostOption | undefined
  selectableHosts: readonly SidebarHostOption[]
  isWebClient: boolean
}): ExecutionHostId | null {
  // A dropped folder's WSL host may still be starting; do not require canSelectAddRepoHost yet.
  if (preferredHost && selectableHosts.includes(preferredHost)) {
    return preferredHost.id
  }
  if (
    defaultHost &&
    selectableHosts.includes(defaultHost) &&
    (canSelectAddRepoHost(defaultHost) ||
      canConnectAddRepoHost(defaultHost) ||
      defaultHost.kind === 'ssh')
  ) {
    return defaultHost.id
  }
  if (defaultWslHost) {
    return defaultWslHost.id
  }
  if (focusedHost && selectableHosts.includes(focusedHost) && canSelectAddRepoHost(focusedHost)) {
    return focusedHost.id
  }
  if (!isWebClient && !offersLocalHost()) {
    const machine =
      selectableHosts.find(canSelectAddRepoHost) ?? selectableHosts.find(canConnectAddRepoHost)
    return machine?.id ?? null
  }
  return pairedWebRuntimeHost?.id ?? (isWebClient ? null : LOCAL_EXECUTION_HOST_ID)
}

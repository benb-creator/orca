import type { SshConnectionCallbacks } from '../../ssh/connection/ssh-connection-callbacks'
import type { SshConnectionState } from '#shared/remote-runtime/ssh/ssh-types'
import { isSshHostCensusInFlight } from '../../ssh/connection/ssh-connection-attribution'
import {
  clearSshCredentialDeclined,
  isSshCredentialDeclined
} from '../../ssh/authentication/ssh-credential-decline'
import {
  connectInFlight,
  credentialRequestedForTarget,
  testingTargets
} from '../../ssh/connection/ssh-connect-attempt-registry'
import { connectionManager } from '../../ssh/application/ssh-application-context'
import { getSshTargetRegistryStore } from '../../ssh/targets/ssh-target-registry'
import { recordSshSignInRequirement } from './ssh-sign-in-requirement'
import { restoreManagedHostPortForwards } from '../../ssh/port-forwarding/ssh-managed-port-forward-restore'
import { requestCredential } from './ssh-passphrase'
import { broadcastSshState } from '../../ssh/application/ssh-renderer-broadcast'
import { setSshHostServerStatus } from '../../ssh/host-server/ssh-host-server-status'

function handleSshConnectionStateChange(targetId: string, state: SshConnectionState): void {
  if (state.status === 'connected') {
    clearSshCredentialDeclined(targetId)
    recordSshSignInRequirement(targetId, getSshTargetRegistryStore(), connectionManager)
  }
  if (testingTargets.has(targetId)) {
    return
  }
  if (
    state.status === 'connected' &&
    (connectInFlight.has(targetId) || isSshHostCensusInFlight(targetId))
  ) {
    // Raw transport connected is premature while the host server decision is still pending.
    broadcastSshState(targetId, {
      targetId,
      status: 'connecting',
      error: state.error,
      reconnectAttempt: state.reconnectAttempt
    })
    return
  }
  broadcastSshState(targetId, state)
  // An explicit connect restores through its own publish; this covers a transport that recovered.
  if (state.status === 'connected') {
    void restoreManagedHostPortForwards(targetId)
  }
}

export function createSshConnectionCallbacks(): SshConnectionCallbacks {
  return {
    onCredentialRequest: (
      targetId,
      kind,
      detail,
      echo,
      signal,
      abandoned,
      userAskpass,
      choices,
      question
    ) => {
      // After Cancel, only explicit connects may prompt again.
      if (isSshCredentialDeclined(targetId, signal)) {
        return Promise.resolve(null)
      }
      // Asked once and then saved, so the host still connects without the user.
      if (kind !== 'folder' && kind !== 'container') {
        credentialRequestedForTarget.add(targetId)
      }
      return requestCredential(
        targetId,
        kind,
        detail,
        echo,
        signal,
        abandoned,
        userAskpass,
        choices,
        question
      )
    },
    onStateChange: handleSshConnectionStateChange,
    onContainerSetup: (targetId, phase) => {
      if (!connectInFlight.has(targetId)) {
        return
      }
      setSshHostServerStatus(targetId, { kind: 'setting-up', phase })
      broadcastSshState(targetId, {
        targetId,
        status: 'connecting',
        error: null,
        reconnectAttempt: 0
      })
    }
  }
}

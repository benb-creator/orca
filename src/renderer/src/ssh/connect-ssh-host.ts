import { translate } from '@/i18n/i18n'
import { isSshConnectInFlight, trackSshConnect } from './ssh-connect-in-flight'
import { toastSshConnectFailure } from './ssh-connect-failure-toast'

/** Connects a saved host; a failure says so in a toast. The first time sets up its container, which takes minutes. */
export async function connectSshHost(targetId: string): Promise<void> {
  if (isSshConnectInFlight(targetId)) {
    return
  }
  try {
    await trackSshConnect(targetId, window.api.ssh.connect({ targetId }))
  } catch (error) {
    toastSshConnectFailure(
      targetId,
      error,
      translate(
        'auto.components.NewWorkspaceComposerCard.hostConnectionFailed',
        'Connection failed'
      )
    )
  }
}

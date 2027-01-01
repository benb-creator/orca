import { hostname, userInfo } from 'node:os'
import { SshConnectionStore } from '../ssh/targets/ssh-connection-store'
import type { Store } from '../persistence/loading-store/store'
import { persistedStore } from '../ssh/application/ssh-application-context'
import { runsInContainer } from './container-only'

/** This computer stands in the list of machines like any other; its work runs in its container too. */
export function ensureThisComputerTarget(store: Store): void {
  // Containers on Windows would need another route to Docker than the shell this one uses.
  if (runsInContainer() || process.platform === 'win32') {
    return
  }
  const targets = new SshConnectionStore(store)
  if (!targets.listTargets().some((target) => target.isThisComputer)) {
    targets.addTarget({
      label: hostname().split('.')[0],
      host: 'localhost',
      port: 22,
      username: userInfo().username,
      isThisComputer: true,
      source: 'manual'
    })
  }
}

/** New projects go to this computer's container, until the user chooses another machine. */
export function preferThisComputerByDefault(targetId: string, environmentId: string): void {
  if (
    persistedStore?.getSshTarget(targetId)?.isThisComputer &&
    !persistedStore.getSettings().activeRuntimeEnvironmentId?.trim()
  ) {
    persistedStore.updateSettings(
      { activeRuntimeEnvironmentId: environmentId },
      { notifyListeners: true }
    )
  }
}

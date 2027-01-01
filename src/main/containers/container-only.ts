import { existsSync } from 'node:fs'
import { CONTAINER_MARKER_PATH } from '#shared/containers/container-marker'

// Unit tests stand for the server in its container.
const isTestWorker = process.env.VITEST === 'true' && '__vitest_worker__' in globalThis
let runsHere: boolean | undefined

/** True inside a container that Orca made; false on every real machine, this computer included. */
export function runsInContainer(): boolean {
  runsHere ??= isTestWorker || existsSync(CONTAINER_MARKER_PATH)
  return runsHere
}

/** Call before anything starts a coding agent or a terminal. */
export function assertRunsInContainer(): void {
  if (!runsInContainer()) {
    throw new Error(
      'Orca runs coding agents and terminals only in a container, never on the computer itself. Please choose a machine for this project.'
    )
  }
}

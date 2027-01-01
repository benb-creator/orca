import { existsSync } from 'node:fs'
import { CONTAINER_MARKER_PATH, CONTAINER_NAME_VARIABLE } from '#shared/containers/container-marker'

// Unit tests stand for the server in its container.
const isTestWorker = process.env.VITEST === 'true' && '__vitest_worker__' in globalThis
let runsHere: boolean | undefined

/** True inside a container; false on every real machine, this computer included. */
export function runsInContainer(): boolean {
  runsHere ??=
    isTestWorker ||
    existsSync(CONTAINER_MARKER_PATH) ||
    // Only the SSH server that Orca starts in a container of the user sets it.
    Boolean(process.env[CONTAINER_NAME_VARIABLE])
  return runsHere
}

/** False in a container that the user made: the agents' settings there belong to the user. */
export function runsInOwnContainer(): boolean {
  return isTestWorker || existsSync(CONTAINER_MARKER_PATH)
}

/** Call before anything starts a coding agent or a terminal. */
export function assertRunsInContainer(): void {
  if (!runsInContainer()) {
    throw new Error(
      'Orca runs coding agents and terminals only in a container, never on the computer itself. Please choose a machine for this project.'
    )
  }
}

/** Orca makes one container for each account of a machine. */
export function ownContainerName(user: string): string {
  return `orca-${user.replaceAll(/[^A-Za-z0-9_.-]/g, '-')}`
}

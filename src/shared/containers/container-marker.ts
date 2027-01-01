/** Baked into Orca's container image. Coding agents and terminals run only where this file exists. */
export const CONTAINER_MARKER_PATH = '/etc/orca-container'
/** Stands for the file in a container that the user made, because Orca does not change that one. */
export const CONTAINER_NAME_VARIABLE = 'ORCA_CONTAINER'
/** Marks the few starts through a shell that must happen on the computer itself, such as Docker's. */
export const ON_THIS_COMPUTER_VARIABLE = 'ORCA_ON_THIS_COMPUTER'

export function onThisComputer(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return { ...env, [ON_THIS_COMPUTER_VARIABLE]: '1' }
}

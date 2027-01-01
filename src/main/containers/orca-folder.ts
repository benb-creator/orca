import { homedir } from 'node:os'
import { join } from 'node:path'
import { orcaFolderOf, orcaSettingsDirectory } from '#shared/app-lifecycle/orca-folder'
import { runsInContainer } from './container-only'

/** Set in a container: the folder of its machine that the user picked. */
export const CONTAINER_FOLDER_VARIABLE = 'ORCA_FOLDER'

/** Where projects and worktrees go, unless the user says otherwise. Never a home folder of a real computer. */
export function orcaFolder(): string {
  if (runsInContainer()) {
    return process.env[CONTAINER_FOLDER_VARIABLE] || join(homedir(), 'orca')
  }
  return orcaFolderOf(appDataPath())
}

/** Logins, key bindings and the like. */
export function orcaUserDir(): string {
  return runsInContainer() ? join(homedir(), '.orca') : join(appDataPath(), 'user')
}

/** Set before anything else runs, and inherited by every worker and child process. */
function appDataPath(): string {
  const path = process.env.ORCA_USER_DATA_PATH || orcaSettingsDirectory()
  if (!path) {
    throw new Error('Orca does not know its folder yet.')
  }
  return path
}

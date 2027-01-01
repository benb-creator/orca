import { isAbsolute, join } from 'node:path'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import { getDefaultWorkspaceDir } from '../../../shared/orca-profiles/constants'
import { orcaFolder } from '../../containers/orca-folder'
import { normalizeRuntimePathForComparison } from '../../../shared/file-access/cross-platform-path'

/** Where Create project suggests new projects on this host. Ignores the seeded workspaceDir (treating it as user intent nests projects inside the worktree root) and repo-relative ones like .orca/worktrees, which name no folder until there is a repo. */
export function getDefaultCreateProjectParent(
  settings: Partial<Pick<GlobalSettings, 'workspaceDir'>>
): string {
  const configured = (settings.workspaceDir ?? '').trim()
  const isUntouchedDefault =
    normalizeRuntimePathForComparison(configured) ===
    normalizeRuntimePathForComparison(getDefaultWorkspaceDir(orcaFolder()))
  if (configured && isAbsolute(configured) && !isUntouchedDefault) {
    return configured
  }
  return defaultProjectsDirectory()
}

export function defaultProjectsDirectory(): string {
  return join(orcaFolder(), 'projects')
}

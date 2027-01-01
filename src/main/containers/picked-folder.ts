import type { ContainerSetupHooks } from './container-setup'

export async function pickedFolder(
  saved: string | undefined,
  place: string,
  home: string,
  hooks: ContainerSetupHooks,
  suggested = ''
): Promise<string> {
  const folder = saved?.trim() || (await hooks.askFolder(place, suggested))?.trim()
  if (!folder) {
    throw new Error(`Orca needs a folder on ${place} for your projects and worktrees.`)
  }
  return sharedFolderPath(folder, home)
}

/** An absolute path. Refuses folders that would let the container change the machine's own setup. */
export function sharedFolderPath(folder: string, home: string): string {
  const expanded = folder.trim().replace(/^~(?=\/|$)/, home)
  const path = expanded.length > 1 ? expanded.replace(/\/+$/, '') : expanded
  // Docker reads commas and quotes in a mount as its own syntax.
  if (!path.startsWith('/') || /[,"\r\n]|\/\.\.?(\/|$)/.test(path)) {
    throw new Error(`"${folder}" can't be a shared folder. Please give its full path.`)
  }
  if (path === '/' || home === path || home.startsWith(`${path}/`)) {
    throw new Error(
      `"${folder}" can't be a shared folder: it holds your whole home folder, with its keys and passwords. Please choose a folder inside it.`
    )
  }
  return path
}

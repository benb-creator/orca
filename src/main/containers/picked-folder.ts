import { errorMessage } from '#shared/errors/error-message'
import type { ContainerSetupHooks, FolderQuestion } from './container-setup'

export type FolderCheck = { folder: string } | { problem: string }

/** Asks until the folder can be used, and says each time why the last answer can't. */
export async function pickedFolder(
  saved: string | undefined,
  question: FolderQuestion,
  home: string,
  hooks: ContainerSetupHooks,
  check: (folder: string) => Promise<FolderCheck> = async (folder) => ({ folder })
): Promise<string> {
  let asked = question
  let answer = saved?.trim()
  for (;;) {
    answer ||= (await hooks.askFolder(asked))?.trim()
    if (!answer) {
      const place = question.container ? `in the container ${question.container} on` : 'on'
      throw new Error(
        `Orca needs a folder ${place} ${question.machine} for your projects and worktrees.`
      )
    }
    const checked = await checkedPath(answer, home, check)
    if ('folder' in checked) {
      return checked.folder
    }
    // A saved folder that fails is mostly one of the machine, so offer what the container has.
    const suggested = (answer === saved?.trim() && question.suggested) || answer
    asked = { ...question, suggested, problem: checked.problem }
    answer = undefined
  }
}

async function checkedPath(
  answer: string,
  home: string,
  check: (folder: string) => Promise<FolderCheck>
): Promise<FolderCheck> {
  let path: string
  try {
    path = sharedFolderPath(answer, home)
  } catch (error) {
    return { problem: errorMessage(error) }
  }
  return check(path)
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

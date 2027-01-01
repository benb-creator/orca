import { quotePosixShell } from '#shared/shell/launch/shell-argument-quoting'
import { lastLines, type ContainerMachine } from './container-machine'
import { parseKeyValueLines, pipeCommand, withVariables } from './container-machine-scripts'
import type { ContainerSetupHooks, MachineFacts, ReadyContainer } from './container-setup'
import {
  CLAUDE_ACCOUNT_SCRIPT,
  ENTER_CONTAINER_SCRIPT,
  FIND_CLAUDE_SCRIPT,
  FOLDER_SCRIPT,
  INSPECT_CONTAINER_SCRIPT,
  PREPARE_SSHD_SCRIPT
} from './existing-container-scripts'
import { pickedFolder, type FolderCheck } from './picked-folder'

/** The running containers on the machine, other than Orca's own, that Claude Code works in. */
export async function findClaudeContainers(
  machine: ContainerMachine,
  facts: MachineFacts
): Promise<string[]> {
  const result = await machine.run(
    withVariables(
      { ORCA_SG: facts.needsGroup ? '1' : '0', ORCA_ACCOUNT_SCRIPT: CLAUDE_ACCOUNT_SCRIPT },
      FIND_CLAUDE_SCRIPT
    )
  )
  return result.stdout.split(/\r?\n/).filter(Boolean)
}

/**
 * Makes a way into a container that the user made. It is never started, stopped or changed; Orca
 * adds only a folder of its own to the home folder of the account that owns the sessions.
 */
export async function enterContainer(
  machine: ContainerMachine,
  facts: MachineFacts,
  name: string,
  /** Undefined asks for it. */
  savedFolder: string | undefined,
  publicKey: string,
  hooks: ContainerSetupHooks
): Promise<ReadyContainer> {
  const onMachine = { ORCA_SG: facts.needsGroup ? '1' : '0', ORCA_CONTAINER: name }
  const where = `the container ${name} on ${facts.machine}`
  const look = await machine.run(
    withVariables(
      { ...onMachine, ORCA_ACCOUNT_SCRIPT: CLAUDE_ACCOUNT_SCRIPT },
      INSPECT_CONTAINER_SCRIPT
    )
  )
  const inside = parseKeyValueLines(look.stdout)
  if (look.code !== 0 || !inside.id) {
    throw new Error(`Orca can't find ${where}. ${lastLines(look)}`.trim())
  }
  if (inside.status !== 'running') {
    throw new Error(`Orca can't open ${where}, because it is not running. Please start it.`)
  }
  if (inside.uid === '0') {
    throw new Error(
      `Claude Code runs as root in ${where}. Orca works only as an ordinary user there.`
    )
  }
  if (!inside.user || !inside.home) {
    throw new Error(`Orca found no Claude Code of an ordinary user in ${where}.`)
  }
  const { user, home } = inside
  const mounts = parseMounts(look.stdout)
  const checkFolder = async (folder: string): Promise<FolderCheck> => {
    const result = await machine.run(
      withVariables(
        {
          ...onMachine,
          ORCA_USER: user,
          ORCA_INSIDE_SCRIPT: withVariables(
            { ORCA_FOLDER: folder, ORCA_MOUNTED_FOLDER: folderInMount(folder, mounts) },
            FOLDER_SCRIPT
          )
        },
        ENTER_CONTAINER_SCRIPT
      )
    )
    const found = parseKeyValueLines(result.stdout)
    if (found.folder) {
      return { folder: found.folder }
    }
    if (!found.problem) {
      throw new Error(`Orca could not open ${where}. ${lastLines(result)}`.trim())
    }
    const problem =
      found.problem === 'missing'
        ? `The container ${name} has no folder ${folder}, and Orca can't make it there.`
        : `${user} can't write to the folder ${folder} in the container ${name}.`
    const usable = mounts
      .filter((mount) => !mount.inside.startsWith(`${home}/.`))
      .map(({ outside }) => outside)
    return {
      problem: usable.length
        ? `${problem} The container can use these folders of ${facts.machine}: ${usable.join(', ')}`
        : problem
    }
  }
  const suggested = ['/', home].includes(inside.directory) ? '' : inside.directory
  const folder = await pickedFolder(
    savedFolder,
    { machine: facts.machine, container: name, suggested },
    home,
    hooks,
    checkFolder
  )
  hooks.onPhase('opening-container')
  const result = await machine.run(
    withVariables(
      {
        ...onMachine,
        ORCA_USER: user,
        ORCA_INSIDE_SCRIPT: withVariables(
          {
            ORCA_CONTAINER: name,
            ORCA_USER: user,
            ORCA_HOME: home,
            ORCA_FOLDER: folder,
            ORCA_PUBLIC_KEY: publicKey
          },
          PREPARE_SSHD_SCRIPT
        )
      },
      ENTER_CONTAINER_SCRIPT
    )
  )
  const values = parseKeyValueLines(result.stdout)
  if (result.code !== 0 || !values.hostKey || !values.serve) {
    throw new Error(`Orca could not open ${where}. ${lastLines(result)}`.trim())
  }
  return {
    container: { name, id: inside.id },
    folder,
    user,
    hostKey: values.hostKey,
    pipeCommand: pipeCommand(
      `exec docker exec -i -u ${quotePosixShell(user)} ${quotePosixShell(name)} sh ${quotePosixShell(values.serve)}`,
      facts.needsGroup
    )
  }
}

type Mount = { outside: string; inside: string }

function parseMounts(output: string): Mount[] {
  return [...output.matchAll(/^mount=([^\t\r\n]+)\t(.+?)\r?$/gm)].map(([, outside, inside]) => ({
    outside: outside!,
    inside: inside!
  }))
}

/** Where the container has a folder of its machine; empty where it can't see it. */
function folderInMount(folder: string, mounts: readonly Mount[]): string {
  const mount = mounts
    .filter(({ outside }) => folder === outside || folder.startsWith(`${outside}/`))
    .toSorted((a, b) => b.outside.length - a.outside.length)[0]
  return mount ? mount.inside + folder.slice(mount.outside.length) : ''
}

/** The label of a host names a container that the user made, next to the machine. */
export function labelWithContainer(
  label: string,
  name: string | undefined,
  previous: string | undefined
): string {
  if (name === previous) {
    // The user may have renamed the host since.
    return label
  }
  const suffix = ` · ${previous}`
  const plain = previous && label.endsWith(suffix) ? label.slice(0, -suffix.length) : label
  return !name || plain.includes(name) ? plain : `${plain} · ${name}`
}

import { quotePosixShell } from '#shared/shell/launch/shell-argument-quoting'
import { lastLines, type ContainerMachine } from './container-machine'
import { parseKeyValueLines, pipeCommand, withVariables } from './container-machine-scripts'
import type { ContainerSetupHooks, MachineFacts, ReadyContainer } from './container-setup'
import {
  CLAUDE_ACCOUNT_SCRIPT,
  ENTER_CONTAINER_SCRIPT,
  FIND_CLAUDE_SCRIPT,
  INSPECT_CONTAINER_SCRIPT,
  PREPARE_SSHD_SCRIPT
} from './existing-container-scripts'
import { pickedFolder } from './picked-folder'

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
  const suggested = ['/', inside.home].includes(inside.directory) ? '' : inside.directory
  const folder = await pickedFolder(
    savedFolder,
    `${facts.machine}, in the container ${name}`,
    inside.home,
    hooks,
    suggested
  )
  hooks.onPhase('opening-container')
  const result = await machine.run(
    withVariables(
      {
        ...onMachine,
        ORCA_USER: inside.user,
        ORCA_INSIDE_SCRIPT: withVariables(
          {
            ORCA_CONTAINER: name,
            ORCA_USER: inside.user,
            ORCA_HOME: inside.home,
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
    user: inside.user,
    hostKey: values.hostKey,
    pipeCommand: pipeCommand(
      `exec docker exec -i -u ${quotePosixShell(inside.user)} ${quotePosixShell(name)} sh ${quotePosixShell(values.serve)}`,
      facts.needsGroup
    )
  }
}

/** The label of a host names a container that the user made, next to the machine. */
export function labelWithContainer(
  label: string,
  name: string | undefined,
  previous: string | undefined
): string {
  const suffix = ` · ${previous}`
  const plain =
    previous && previous !== name && label.endsWith(suffix)
      ? label.slice(0, -suffix.length)
      : label
  return !name || plain.includes(name) ? plain : `${plain} · ${name}`
}

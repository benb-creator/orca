import type {
  SshContainerQuestion,
  SshContainerSetupPhase,
  SshTarget
} from '#shared/remote-runtime/ssh/ssh-types'
import { quotePosixShell } from '#shared/shell/launch/shell-argument-quoting'
import { CONTAINER_DOCKERFILE, CONTAINER_IMAGE_TAG } from './container-image'
import { lastLines, type ContainerMachine, type MachineResult } from './container-machine'
import { ownContainerName } from './container-only'
import { enterContainer, findClaudeContainers } from './existing-container'
import { orcaFolder } from './orca-folder'
import { pickedFolder, sharedFolderPath } from './picked-folder'
import {
  CONTAINER_SCRIPT,
  LINUX_DOCKER_SCRIPT,
  MAC_DOCKER_SCRIPT,
  PROBE_SCRIPT,
  ROOT_GRANTED,
  containerPipeCommand,
  parseKeyValueLines,
  withVariables
} from './container-machine-scripts'

const MAX_PASSWORD_TRIES = 3

export type FolderQuestion = SshContainerQuestion & { machine: string; suggested?: string }

export type ContainerSetupHooks = {
  onPhase: (phase: SshContainerSetupPhase) => void
  /** The password of the user for sudo; null when the user closes the question. */
  askSudoPassword: (machineName: string) => Promise<string | null>
  /** Where Orca may keep projects and worktrees; null when the user closes the question. */
  askFolder: (question: FolderQuestion) => Promise<string | null>
  /** Which container to work in, the last one is Orca's own; null when the user closes the question. */
  askContainer: (machineName: string, names: string[]) => Promise<string | null>
}

export type ReadyContainer = {
  container: NonNullable<SshTarget['containerInUse']>
  /** The folder that the user picked. */
  folder: string
  /** The account in the container. */
  user: string
  hostKey: string
  /** Run on the machine, its stdin and stdout are one SSH connection to the container. */
  pipeCommand: string
}

export type MachineFacts = {
  os: string
  user: string
  uid: string
  gid: string
  home: string
  machine: string
  timezone: string
  gitName: string
  gitEmail: string
  docker: 'ok' | 'missing' | 'denied' | 'stopped'
  needsGroup: boolean
  root: 'self' | 'free' | 'password' | 'none'
}

/**
 * Installs Docker where it is missing, then goes into the container the user picked. That is one
 * with Claude Code that is there already, or Orca's own.
 */
export async function setUpContainer(
  machine: ContainerMachine,
  target: SshTarget,
  publicKey: string,
  hooks: ContainerSetupHooks
): Promise<ReadyContainer> {
  const facts = await ensureDocker(machine, hooks)
  const own = ownContainerName(facts.user)
  const saved = target.container?.trim()
  const picked = saved || (await askedContainer(machine, target, facts, own, hooks))
  return picked === own
    ? setUpOwnContainer(machine, target, facts, own, publicKey, hooks)
    : enterContainer(machine, facts, picked, saved ? target.folder : undefined, publicKey, hooks)
}

async function askedContainer(
  machine: ContainerMachine,
  target: SshTarget,
  facts: MachineFacts,
  own: string,
  hooks: ContainerSetupHooks
): Promise<string> {
  // Orca makes the machines it owns itself, so nobody works there yet.
  const found = target.owner ? [] : await findClaudeContainers(machine, facts)
  if (found.length === 0) {
    return own
  }
  const picked = await hooks.askContainer(facts.machine, [...found, own])
  if (!picked) {
    throw new Error(`Orca needs to know which container to use on ${facts.machine}.`)
  }
  return picked
}

/** Creates or starts the container for this user. */
async function setUpOwnContainer(
  machine: ContainerMachine,
  target: SshTarget,
  facts: MachineFacts,
  container: string,
  publicKey: string,
  hooks: ContainerSetupHooks
): Promise<ReadyContainer> {
  const folder = await pickedFolder(
    target.isThisComputer ? orcaFolder() : target.folder,
    { machine: facts.machine },
    facts.home,
    hooks
  )
  hooks.onPhase('creating-container')
  // Coding agents refuse to work as root, and files of an ordinary user stay usable on the machine.
  const isRoot = facts.uid === '0'
  const user = isRoot ? 'orca' : facts.user
  const home = isRoot ? '/home/orca' : facts.home
  // Never the whole folder: on this computer it also holds the app's data, with its logins.
  const ownFolders = [`${folder}/projects`, `${folder}/workspaces`]
  const folders = [
    ...ownFolders,
    ...(target.sharedFolders ?? []).map((shared) => sharedFolderPath(shared, facts.home))
  ]
  const result = await machine.run(
    withVariables(
      {
        ORCA_SG: facts.needsGroup ? '1' : '0',
        ORCA_CONTAINER: container,
        ORCA_IMAGE: CONTAINER_IMAGE_TAG,
        ORCA_HOSTNAME: containerHostname(facts.machine),
        ORCA_MACHINE: facts.machine,
        ORCA_USER: user,
        ORCA_UID: isRoot ? '1000' : facts.uid,
        ORCA_GID: isRoot ? '1000' : facts.gid,
        ORCA_HOME: home,
        ORCA_FOLDER: folder,
        ORCA_OWN_FOLDERS: ownFolders.join('\n'),
        ORCA_FOLDERS: folders.join('\n'),
        ORCA_TZ: facts.timezone,
        ORCA_GIT_NAME: facts.gitName,
        ORCA_GIT_EMAIL: facts.gitEmail,
        ORCA_PUBLIC_KEY: publicKey
      },
      CONTAINER_SCRIPT
    ),
    CONTAINER_DOCKERFILE
  )
  const values = parseKeyValueLines(result.stdout)
  if (result.code !== 0 || !values.user || !values.hostKey) {
    throw new Error(
      `The container on ${facts.machine} could not be started. ${lastLines(result)}`.trim()
    )
  }
  return {
    // By name, because its home folder outlives it.
    container: { name: container, id: container },
    folder,
    user: values.user,
    // Type and key only; the comment names the container.
    hostKey: values.hostKey.split(' ').slice(0, 2).join(' '),
    pipeCommand: containerPipeCommand(container, facts.needsGroup)
  }
}

async function ensureDocker(
  machine: ContainerMachine,
  hooks: ContainerSetupHooks
): Promise<MachineFacts> {
  const before = await probe(machine)
  if (before.docker === 'ok') {
    return before
  }
  hooks.onPhase('installing-docker')
  const result =
    before.os === 'Darwin'
      ? await machine.run(MAC_DOCKER_SCRIPT)
      : before.os === 'Linux'
        ? await runAsRoot(
            machine,
            before,
            withVariables({ ORCA_USER: before.user }, LINUX_DOCKER_SCRIPT),
            hooks
          )
        : null
  if (!result) {
    throw new Error(`Orca can install Docker on Linux and macOS only, not on ${before.os}.`)
  }
  const after = result.code === 0 ? await probe(machine) : before
  if (after.docker !== 'ok') {
    throw new Error(`Docker is not ready on ${before.machine}. ${lastLines(result)}`.trim())
  }
  return after
}

async function probe(machine: ContainerMachine): Promise<MachineFacts> {
  const result = await machine.run(PROBE_SCRIPT)
  const values = parseKeyValueLines(result.stdout)
  if (!values.docker || !values.root || !values.home) {
    throw new Error(`The machine gave no usable answer. ${lastLines(result)}`.trim())
  }
  return { ...values, needsGroup: values.sg === '1' } as unknown as MachineFacts
}

async function runAsRoot(
  machine: ContainerMachine,
  facts: MachineFacts,
  script: string,
  hooks: ContainerSetupHooks
): Promise<MachineResult> {
  const asCommand = `/bin/sh -c ${quotePosixShell(script)}`
  switch (facts.root) {
    case 'self':
      return machine.run(script)
    case 'free':
      return machine.run(`sudo -n ${asCommand}`)
    case 'none':
      throw new Error(
        `Docker must be installed on ${facts.machine}, but ${facts.user} may not do that there.`
      )
  }
  for (let tries = 0; tries < MAX_PASSWORD_TRIES; tries++) {
    const password = await hooks.askSudoPassword(facts.machine)
    if (password === null) {
      break
    }
    const result = await machine.run(`sudo -S -k -p '' ${asCommand}`, `${password}\n`)
    if (result.stdout.includes(ROOT_GRANTED)) {
      return result
    }
  }
  throw new Error(`Docker was not installed on ${facts.machine}: sudo needs the right password.`)
}

function containerHostname(machine: string): string {
  const name = machine.toLowerCase().replaceAll(/[^a-z0-9-]/g, '-')
  return `${name.slice(0, 50)}-container`
}

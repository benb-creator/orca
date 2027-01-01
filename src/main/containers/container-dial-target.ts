import { access, chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { runProcess } from '@orca/process-host'
import { getAppEnvironment } from '#shared/app-lifecycle/app-environment'
import { listEnvironments } from '#shared/remote-runtime/host-store/runtime-environment-store'
import { getManagedOrcadFenceEnvironmentId } from '#shared/remote-runtime/ssh/managed-orcad-ssh-owner'
import type { SshContainerQuestion, SshTarget } from '#shared/remote-runtime/ssh/ssh-types'
import type { SshConnectionCallbacks } from '../ssh/connection/ssh-connection-callbacks'
import { getManagedServerActions } from '../runtime/hosts/management/managed-server-actions-registry'
import { persistedStore } from '../ssh/application/ssh-application-context'
import { connectRegisteredSshTarget } from '../ssh/targets/ssh-target-registry'
import { openLocalMachine, openSshMachine } from './container-machine'
import { setUpContainer, type ReadyContainer } from './container-setup'
import { labelWithContainer } from './existing-container'

const CONTAINER_HOST_ALIAS = 'orca-container'

/**
 * Every saved host is a machine, and Orca never works on the machine itself: this opens a
 * container there and returns the target that leads into it. The container opens no port; its SSH
 * connection runs through `docker exec`, and for another computer through the SSH login there.
 */
export async function dialTargetInContainer(
  requested: SshTarget,
  callbacks: SshConnectionCallbacks,
  signal: AbortSignal
): Promise<SshTarget> {
  // One connect can dial several times; what the user picked at the first is only in the store.
  const { container, folder } = persistedStore?.getSshTarget(requested.id) ?? requested
  const target = { ...requested, container, folder }
  if (process.platform === 'win32') {
    throw new Error('Containers need Orca on Linux or macOS so far.')
  }
  const root = join(getAppEnvironment().getPath('userData'), 'containers')
  const identityFile = join(root, 'id_ed25519')
  const publicKey = await ensureKey(root, identityFile)
  const machine = target.isThisComputer
    ? openLocalMachine(signal)
    : await openSshMachine(target, callbacks, signal)
  const ask = async (
    kind: 'folder' | 'container',
    detail: string,
    choices: string[],
    question?: SshContainerQuestion
  ): Promise<string | null> =>
    (await callbacks.onCredentialRequest?.(
      target.id,
      kind,
      detail,
      true,
      signal,
      undefined,
      undefined,
      choices,
      question
    )) ?? null
  let picked: string | null = null
  try {
    const ready = await setUpContainer(machine, target, publicKey, {
      onPhase: (phase) => callbacks.onContainerSetup?.(target.id, phase),
      askSudoPassword: async (machineName) =>
        (await callbacks.onCredentialRequest?.(
          target.id,
          'password',
          `sudo on ${machineName}, to install Docker`,
          false,
          signal
        )) ?? null,
      askFolder: ({ machine: name, suggested = '', container, problem }) =>
        ask('folder', name, [suggested], { container, problem }),
      askContainer: async (machineName, names) =>
        (picked = await ask('container', machineName, names))
    })
    const label = await rememberContainer(target, picked, ready)
    const configFile = await writeContainerSshConfig(
      join(root, target.id),
      identityFile,
      ready,
      machine.proxyCommand(ready.pipeCommand)
    )
    return {
      id: target.id,
      label,
      generation: target.generation,
      owner: target.owner,
      source: 'ssh-config',
      configHost: CONTAINER_HOST_ALIAS,
      host: CONTAINER_HOST_ALIAS,
      port: 22,
      username: ready.user,
      sshConfigFile: configFile,
      usesSystemSsh: true
    }
  } finally {
    await machine.close()
  }
}

/** Saves what the user picked, and returns the label of the host, which names the container. */
async function rememberContainer(
  target: SshTarget,
  picked: string | null,
  { container, folder }: ReadyContainer
): Promise<string> {
  const servers = await listEnvironments(getAppEnvironment().getPath('userData'))
  const saved = persistedStore?.getSshTarget(target.id)
  if (!saved) {
    return target.label
  }
  const isOwn = container.id === container.name
  const inUse = saved.containerInUse
  const label = labelWithContainer(saved.label, isOwn ? undefined : container.name, inUse?.name)
  const claimed = getManagedOrcadFenceEnvironmentId(saved)
  // The first connect claims an id before there is a server; only a listed one is anywhere.
  const environmentId = servers.some(({ id }) => id === claimed) ? claimed : null
  // A host without this note was set up when there was only Orca's own container.
  const isElsewhere = environmentId && (inUse ? inUse.id !== container.id : !isOwn)
  persistedStore?.parts.sshTargets.updateSshTarget(target.id, {
    label,
    folder,
    ...(picked ? { container: picked } : {}),
    ...(isElsewhere ? {} : { containerInUse: container })
  })
  if (isElsewhere) {
    void setUpServerAgain(target.id, environmentId).catch((error) =>
      console.warn('[containers] Could not set up the server in the other container:', error)
    )
    throw new Error(
      `Please wait. Orca sets up its server in the container ${container.name} and then connects by itself.`
    )
  }
  return label
}

/** The server that Orca knows is in another container, or in one that was made again since. */
async function setUpServerAgain(targetId: string, environmentId: string): Promise<void> {
  const wasDefault = persistedStore?.getSettings().activeRuntimeEnvironmentId === environmentId
  const setDefault = (id: string | null): void =>
    void persistedStore?.updateSettings(
      { activeRuntimeEnvironmentId: id },
      { notifyListeners: true }
    )
  if (wasDefault) {
    // The default server can't be forgotten.
    setDefault(null)
  }
  const result = await getManagedServerActions()?.forget(environmentId)
  if (result?.outcome !== 'forgotten') {
    return
  }
  const { managedServer } = await connectRegisteredSshTarget(targetId)
  if (wasDefault && managedServer?.kind === 'managed') {
    setDefault(managedServer.environmentId)
  }
}

async function ensureKey(root: string, identityFile: string): Promise<string> {
  await mkdir(root, { recursive: true, mode: 0o700 })
  const exists = await access(identityFile).then(
    () => true,
    () => false
  )
  if (!exists) {
    const made = await runProcess({
      program: 'ssh-keygen',
      args: ['-q', '-t', 'ed25519', '-N', '', '-C', 'orca', '-f', identityFile]
    })
    if (made.code !== 0) {
      throw new Error(`Orca could not make its SSH key for the containers. ${made.stderr}`.trim())
    }
  }
  return (await readFile(`${identityFile}.pub`, 'utf8')).trim()
}

async function writeContainerSshConfig(
  directory: string,
  identityFile: string,
  container: ReadyContainer,
  proxyCommand: string
): Promise<string> {
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const knownHosts = join(directory, 'known_hosts')
  await writeFile(knownHosts, `${CONTAINER_HOST_ALIAS} ${container.hostKey}\n`, { mode: 0o600 })
  const configFile = join(directory, 'ssh_config')
  const quotedPath = (path: string): string => `"${path.replaceAll('%', '%%')}"`
  await writeFile(
    configFile,
    [
      `Host ${CONTAINER_HOST_ALIAS}`,
      `  User ${container.user}`,
      `  IdentityFile ${quotedPath(identityFile)}`,
      '  IdentitiesOnly yes',
      '  IdentityAgent none',
      '  PreferredAuthentications publickey',
      `  UserKnownHostsFile ${quotedPath(knownHosts)}`,
      '  GlobalKnownHostsFile none',
      '  StrictHostKeyChecking yes',
      '  UpdateHostKeys no',
      `  ProxyCommand ${proxyCommand}`,
      ''
    ].join('\n'),
    { mode: 0o600 }
  )
  await chmod(configFile, 0o600)
  return configFile
}

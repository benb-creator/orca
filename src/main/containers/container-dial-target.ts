import { access, chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { runProcess } from '@orca/process-host'
import { getAppEnvironment } from '#shared/app-lifecycle/app-environment'
import type { SshTarget } from '#shared/remote-runtime/ssh/ssh-types'
import type { SshConnectionCallbacks } from '../ssh/connection/ssh-connection-callbacks'
import { persistedStore } from '../ssh/application/ssh-application-context'
import { openLocalMachine, openSshMachine } from './container-machine'
import { setUpContainer, type ReadyContainer } from './container-setup'

const CONTAINER_HOST_ALIAS = 'orca-container'

/**
 * Every saved host is a machine, and Orca never works on the machine itself: this prepares the
 * container there and returns the target that leads into it. The container opens no port; its SSH
 * connection runs through `docker exec`, and for another computer through the SSH login there.
 */
export async function dialTargetInContainer(
  target: SshTarget,
  callbacks: SshConnectionCallbacks,
  signal: AbortSignal
): Promise<SshTarget> {
  if (process.platform === 'win32') {
    throw new Error('Containers need Orca on Linux or macOS so far.')
  }
  const root = join(getAppEnvironment().getPath('userData'), 'containers')
  const identityFile = join(root, 'id_ed25519')
  const publicKey = await ensureKey(root, identityFile)
  const machine = target.isThisComputer
    ? openLocalMachine(signal)
    : await openSshMachine(target, callbacks, signal)
  try {
    const container = await setUpContainer(machine, target, publicKey, {
      onPhase: (phase) => callbacks.onContainerSetup?.(target.id, phase),
      askSudoPassword: async (machineName) =>
        (await callbacks.onCredentialRequest?.(
          target.id,
          'password',
          `sudo on ${machineName}, to install Docker`,
          false,
          signal
        )) ?? null,
      askFolder: async (machineName) =>
        (await callbacks.onCredentialRequest?.(target.id, 'folder', machineName, true, signal)) ??
        null
    })
    if (container.folder !== target.folder) {
      persistedStore?.parts.sshTargets.updateSshTarget(target.id, { folder: container.folder })
    }
    const configFile = await writeContainerSshConfig(
      join(root, target.id),
      identityFile,
      container,
      machine.proxyCommand(container.pipeCommand)
    )
    return {
      id: target.id,
      label: target.label,
      generation: target.generation,
      owner: target.owner,
      source: 'ssh-config',
      configHost: CONTAINER_HOST_ALIAS,
      host: CONTAINER_HOST_ALIAS,
      port: 22,
      username: container.user,
      sshConfigFile: configFile,
      usesSystemSsh: true
    }
  } finally {
    await machine.close()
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

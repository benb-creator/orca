import { StringDecoder } from 'node:string_decoder'
import { runProcess } from '@orca/process-host'
import type { SshTarget } from '#shared/remote-runtime/ssh/ssh-types'
import { quotePosixShell } from '#shared/shell/launch/shell-argument-quoting'
import type { SshConnectionCallbacks } from '../ssh/connection/ssh-connection-callbacks'
import { buildSshArgs } from '../ssh/system-transport/system-ssh-args'
import { findSystemSshAsync } from '../ssh/system-transport/system-ssh-binary'
import { onThisComputer } from '#shared/containers/container-marker'

// Installing Docker and building the image both download hundreds of megabytes.
const SCRIPT_TIMEOUT_MS = 30 * 60_000
const MAX_OUTPUT_CHARS = 256 * 1024

export type MachineResult = { code: number | null; stdout: string; stderr: string }

/** The computer a container runs on: this one, or one reached through the user's own SSH setup. */
export type ContainerMachine = {
  run: (script: string, input?: string) => Promise<MachineResult>
  /** An OpenSSH ProxyCommand that runs `command` on the machine and passes its stdin and stdout on. */
  proxyCommand: (command: string) => string
  close: () => Promise<void>
}

// OpenSSH expands "%" in a ProxyCommand.
const asProxyCommand = (words: string[]): string =>
  words.map(quotePosixShell).join(' ').replaceAll('%', '%%')

export function openLocalMachine(signal: AbortSignal): ContainerMachine {
  return {
    run: (script, input = '') =>
      runProcess({
        program: '/bin/sh',
        args: ['-c', script],
        env: onThisComputer(),
        input,
        timeoutMs: SCRIPT_TIMEOUT_MS,
        signal
      }),
    proxyCommand: (command) => asProxyCommand(['/bin/sh', '-c', command]),
    close: async () => {}
  }
}

export async function openSshMachine(
  target: SshTarget,
  callbacks: SshConnectionCallbacks,
  signal: AbortSignal
): Promise<ContainerMachine> {
  const sshPath = await findSystemSshAsync()
  if (!sshPath) {
    throw new Error('No ssh program was found. Please install OpenSSH on this computer.')
  }
  const { SshConnection } = await import('../ssh/connection/ssh-connection')
  // The system's ssh, so that the container's own connection can share this login.
  const connection = new SshConnection(
    { ...target, usesSystemSsh: true },
    {
      ...callbacks,
      onStateChange: (targetId, state) => {
        // The host is connected only once its container is.
        if (state.status !== 'connected' && state.status !== 'disconnected') {
          callbacks.onStateChange(targetId, state)
        }
      }
    }
  )
  const close = (): Promise<void> => connection.disconnect({ quiet: true })
  const onAbort = (): void => void close()
  signal.addEventListener('abort', onAbort, { once: true })
  try {
    await connection.connect()
  } catch (error) {
    signal.removeEventListener('abort', onAbort)
    await close()
    throw error
  }
  return {
    run: async (script, input = '') => {
      const channel = await connection.exec(script, { signal })
      return new Promise((resolve, reject) => {
        const stdout = collectText(channel)
        const stderr = collectText(channel.stderr)
        const timer = setTimeout(() => channel.close(), SCRIPT_TIMEOUT_MS)
        channel.on('error', (error: Error) => {
          clearTimeout(timer)
          reject(error)
        })
        channel.on('close', (code?: number | null) => {
          // The stream closes first, without a code; the ssh process follows with one.
          if (code !== undefined) {
            clearTimeout(timer)
            resolve({ code, stdout: stdout(), stderr: stderr() })
          }
        })
        channel.end(input)
      })
    },
    proxyCommand: (command) =>
      asProxyCommand([
        sshPath,
        ...buildSshArgs(connection.getTarget(), connection.getSystemSshBuildArgsOptions()),
        `/bin/sh -c ${quotePosixShell(command)}`
      ]),
    close: async () => {
      signal.removeEventListener('abort', onAbort)
      await close()
    }
  }
}

/** Keeps the end of a long output, where a failed command says why. */
function collectText(stream: NodeJS.ReadableStream): () => string {
  const decoder = new StringDecoder('utf8')
  let text = ''
  stream.on('data', (chunk: Buffer) => {
    text = (text + decoder.write(chunk)).slice(-MAX_OUTPUT_CHARS)
  })
  return () => text
}

/** The end of what a failed script said. */
export function lastLines(result: MachineResult): string {
  return result.stderr.trim().split('\n').slice(-6).join('\n')
}

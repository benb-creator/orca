import { basename } from 'node:path'

export type ProcessInfo = { pid: number; parentPid: number; args: readonly string[] }

const SYSTEM_INITS = new Set(['systemd', 'init', 'launchd'])
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ash', 'fish', 'ksh'])
const LIVE_ON = new Set(['tmux', 'screen', 'zellij', 'sshd', 'dockerd', 'containerd-shim'])

function programName(args: readonly string[]): string {
  const program = (args[0] ?? '').split(/[\s:]/)[0] ?? ''
  return basename(program.replace(/^-/, '')).toLowerCase()
}

export const isShell = ({ args }: ProcessInfo): boolean => SHELLS.has(programName(args))

/** A process that goes on when the program below it ends. */
function livesOnWithoutChild({ pid, args }: ProcessInfo): boolean {
  const name = programName(args)
  if (pid === 1 && SYSTEM_INITS.has(name)) {
    return true
  }
  if (SHELLS.has(name)) {
    // A shell with a script or -c ends with it; a prompt does not.
    return args.slice(1).every((arg) => /^-[il]+$|^--login$/.test(arg))
  }
  return LIVE_ON.has(name) || args.includes('remote-control')
}

/** Whether ending the first process of `chain` (itself, its parent, and so on up) stops its
 *  container. When in doubt, it does. */
export function keepsContainerRunning(chain: readonly ProcessInfo[]): boolean {
  const top = chain.at(-1)
  if (top && top.pid !== 1 && top.parentPid === 0) {
    // Started from outside, such as by `docker exec`.
    return false
  }
  return !chain.slice(1).some(livesOnWithoutChild)
}

import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import type { ProcessInfo } from './container-main-process'

const execFileAsync = promisify(execFile)
const MAX_DEPTH = 64
const ORCA_CHILD_VARIABLE = /(?:^|\0)ORCA_(?:AGENT_SESSION_ID|PANE_KEY)=/

async function readProcess(pid: number): Promise<ProcessInfo | null> {
  try {
    if (process.platform !== 'linux') {
      const { stdout } = await execFileAsync('ps', ['-o', 'ppid=,args=', '-p', String(pid)])
      const found = /^\s*(\d+)\s+(.*)$/m.exec(stdout)
      return found ? { pid, parentPid: Number(found[1]), args: found[2]!.split(' ') } : null
    }
    const [stat, commandLine] = await Promise.all([
      readFile(`/proc/${pid}/stat`, 'utf8'),
      readFile(`/proc/${pid}/cmdline`, 'utf8')
    ])
    // The program's name in parentheses may itself hold spaces and parentheses.
    const [state, parentPid] = stat.slice(stat.lastIndexOf(')') + 2).split(' ')
    return state === 'Z'
      ? null
      : { pid, parentPid: Number(parentPid), args: commandLine.split('\0').filter(Boolean) }
  } catch {
    return null
  }
}

/** The process and its parents, nearest first. */
export async function readProcessChain(pid: number): Promise<ProcessInfo[]> {
  const chain: ProcessInfo[] = []
  for (let next = pid; next > 0 && chain.length < MAX_DEPTH;) {
    const info = await readProcess(next)
    if (!info) {
      break
    }
    chain.push(info)
    next = info.parentPid
  }
  return chain
}

/** False also for an ended process whose parent has not collected it yet. */
export async function isProcessRunning(pid: number): Promise<boolean> {
  return (await readProcess(pid)) !== null
}

/** A chat or a terminal of Orca, which Orca shows itself. */
export async function isOrcaChild(chain: readonly ProcessInfo[]): Promise<boolean> {
  if (chain.slice(1).some(({ pid }) => pid === process.pid)) {
    return true
  }
  if (process.platform !== 'linux' || !chain[0]) {
    return false
  }
  const variables = await readFile(`/proc/${chain[0].pid}/environ`, 'utf8').catch(() => '')
  return ORCA_CHILD_VARIABLE.test(variables)
}

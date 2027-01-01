import { basename } from 'node:path'

// Starting a missing program fails like an agent that isn't installed, which every caller handles.
const REFUSED_DIRECTORY = '/orca-runs-agents-only-in-containers'

// Empty inside a container. Kept apart from the agent catalog, which is too large for worker code.
let agentPrograms: ReadonlySet<string> = new Set()

export function refuseAgentPrograms(programs: ReadonlySet<string>): void {
  agentPrograms = programs
}

export function guardedProgram(program: string): string {
  const name = basename(program.replaceAll('\\', '/')).replace(/\.(exe|cmd|bat|ps1)$/i, '')
  return agentPrograms.has(name) ? `${REFUSED_DIRECTORY}/${name}` : program
}

/** The same for a shell command, which starts with its program. */
export function guardedCommand(command: string): string {
  const program = /^\s*(?:"([^"]+)"|'([^']+)'|(\S+))/.exec(command)
  const name = program?.[1] ?? program?.[2] ?? program?.[3]
  return name ? (guardedProgram(name) === name ? command : REFUSED_DIRECTORY) : command
}

/** Import first in a process entry: outside a container, no installed coding agent can be started. */
import childProcess from 'node:child_process'
import { syncBuiltinESMExports } from 'node:module'
import { promisify } from 'node:util'
import {
  TUI_AGENT_CONFIG,
  getTuiAgentDetectCommands
} from '#shared/agent-launch/catalog/tui-agent-config'
import { withdrawLocalHost } from '#shared/containers/local-host-offer'
import { guardedCommand, guardedProgram, refuseAgentPrograms } from './agent-program-refusal'
import { runsInContainer } from './container-only'

type Callable = (program: string, ...rest: unknown[]) => unknown

function installAgentProgramGuard(): void {
  const agentPrograms = new Set(Object.values(TUI_AGENT_CONFIG).flatMap(getTuiAgentDetectCommands))
  // Orca's own command line tool drives the app; it is no coding agent.
  for (const own of ['orca', 'orca-dev', 'orca-ide']) {
    agentPrograms.delete(own)
  }
  refuseAgentPrograms(agentPrograms)
  const target = childProcess as unknown as Record<string, Callable>
  for (const [names, guard] of [
    [['spawn', 'spawnSync', 'execFile', 'execFileSync'], guardedProgram],
    [['exec', 'execSync'], guardedCommand]
  ] as const) {
    for (const name of names) {
      const original = target[name]
      const wrap =
        (call: Callable): Callable =>
        (program, ...rest) =>
          call(typeof program === 'string' ? guard(program) : program, ...rest)
      const guarded = wrap(original)
      const promised = (original as unknown as Record<symbol, Callable>)[promisify.custom]
      if (promised) {
        Object.defineProperty(guarded, promisify.custom, { value: wrap(promised) })
      }
      target[name] = guarded
    }
  }
  syncBuiltinESMExports()
}

if (!runsInContainer()) {
  installAgentProgramGuard()
  withdrawLocalHost()
}

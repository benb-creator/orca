import { expect, it } from 'vitest'
import { keepsContainerRunning, type ProcessInfo } from './container-main-process'

const claude = ['claude', '--remote-control']

// From the container's first process down to the session.
const chain = (...programs: string[][]): ProcessInfo[] =>
  programs.map((args, index) => ({ pid: index + 1, parentPid: index, args })).toReversed()

it.each<[string, ProcessInfo[], boolean]>([
  ['the first process', chain(claude), true],
  ['below an init for containers', chain(['/sbin/docker-init', '--', ...claude], claude), true],
  ['below a start script', chain(['/bin/sh', '/start.sh'], claude), true],
  ['below bash -c', chain(['bash', '-c', 'claude --remote-control; true'], claude), true],
  ['below an unknown program', chain(['launcher'], claude), true],
  ['below a shell prompt', chain(['bash'], claude), false],
  ['in tmux', chain(['tini', '--', 'tmux'], ['tmux: server'], ['-bash'], claude), false],
  ['a child of the server mode', chain(['claude', 'remote-control'], ['claude', '--print']), false],
  ['on a machine with systemd', chain(['/usr/lib/systemd/systemd'], claude), false],
  ['started by docker exec', [{ pid: 40, parentPid: 0, args: claude }], false],
  ['unreadable', [], true]
])('says whether a session keeps its container: %s', (_name, processes, expected) => {
  expect(keepsContainerRunning(processes)).toBe(expected)
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { createRequire } from 'node:module'
import { onThisComputer } from '#shared/containers/container-marker'
import { createComputerProgramGuardBanner } from '../../../config/build-plugins/computer-program-guard-banner'
import { sharedFolderPath } from './picked-folder'
import type * as NodeFs from 'node:fs'

describe('only in containers', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('refuses terminals and agents on the computer itself', async () => {
    vi.resetModules()
    vi.stubEnv('VITEST', undefined)
    vi.stubEnv('ORCA_CONTAINER', undefined)
    vi.doMock('node:fs', async (original) => ({
      ...(await original<typeof NodeFs>()),
      existsSync: () => false
    }))
    const { assertRunsInContainer } = await import('./container-only')
    expect(() => assertRunsInContainer()).toThrow('only in a container')
    vi.doUnmock('node:fs')
  })

  it('starts nothing on the computer itself but what connects and shows', () => {
    const started: string[] = []
    const record = (program: string): void => void started.push(program)
    const childProcess = Object.fromEntries(
      ['spawn', 'spawnSync', 'execFile', 'execFileSync', 'exec', 'execSync'].map((name) => [
        name,
        (program: string) => record(program)
      ])
    ) as Record<string, (program: string, ...rest: unknown[]) => void>
    const load = (name: string): unknown =>
      name === 'node:child_process'
        ? childProcess
        : name === 'node:fs'
          ? { existsSync: () => false }
          : name === 'node:module'
            ? { syncBuiltinESMExports: () => {} }
            : createRequire(import.meta.url)(name)
    const fakeProcess = { env: {} as NodeJS.ProcessEnv, execPath: '/opt/Orca/orca' }
    const install = new Function('require', 'process', 'console', createComputerProgramGuardBanner())
    install(load, fakeProcess, { warn: () => {} })
    const starts = (name: string, ...args: [string, ...unknown[]]): boolean => {
      started.length = 0
      childProcess[name](...args)
      return started[0] === args[0]
    }

    for (const program of ['/home/me/.local/bin/claude', 'codex', 'npm', 'python3', '/bin/sh']) {
      expect(starts('spawn', program, ['--version'], {}), program).toBe(false)
    }
    expect(starts('execFile', 'git', ['clone', 'x'])).toBe(false)
    expect(starts('exec', 'ssh host; npm install')).toBe(false)
    expect(starts('spawn', 'ssh', [], { shell: true })).toBe(false)
    expect(starts('spawn', 'nice', ['-n', '19', 'claude'])).toBe(false)
    const wrapper = '/opt/Orca/resources/bin/orca-provider-exec'
    expect(starts('spawn', wrapper, ['--', 'claude'])).toBe(false)
    expect(starts('spawn', wrapper, ['--', 'systemd-run', '/opt/Orca/orca'])).toBe(true)

    expect(starts('spawn', '/usr/bin/ssh', ['host'])).toBe(true)
    expect(starts('execFile', 'git', ['--version'])).toBe(true)
    expect(starts('spawn', '/opt/Orca/resources/bin/helper', [])).toBe(true)
    expect(starts('spawn', 'systemd-run', ['--user', '/opt/Orca/orca'])).toBe(true)
    expect(starts('spawn', '/bin/sh', ['-c', 'docker ps'], { env: onThisComputer({}) })).toBe(true)
  })

  it('shares folders of the machine, but never the whole home folder', () => {
    expect(sharedFolderPath('~/projects/', '/home/me')).toBe('/home/me/projects')
    for (const folder of ['~', '/', '/home', 'projects', '/srv/../home/me', '/a,b']) {
      expect(() => sharedFolderPath(folder, '/home/me')).toThrow("can't be a shared folder")
    }
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { guardedCommand, guardedProgram, refuseAgentPrograms } from './agent-program-refusal'
import { sharedFolderPath } from './container-setup'
import type * as NodeFs from 'node:fs'

describe('only in containers', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('refuses terminals and agents on the computer itself', async () => {
    vi.resetModules()
    vi.stubEnv('VITEST', undefined)
    vi.doMock('node:fs', async (original) => ({
      ...(await original<typeof NodeFs>()),
      existsSync: () => false
    }))
    const { assertRunsInContainer } = await import('./container-only')
    expect(() => assertRunsInContainer()).toThrow('only in a container')
    vi.doUnmock('node:fs')
  })

  it('hides an installed agent from every way to start it, and nothing else', () => {
    refuseAgentPrograms(new Set(['claude', 'codex']))
    expect(guardedProgram('/home/me/.local/bin/claude')).not.toContain('/home/me')
    expect(guardedProgram('C:\\npm\\codex.cmd')).toContain('only-in-containers')
    expect(guardedProgram('/usr/bin/git')).toBe('/usr/bin/git')
    expect(guardedCommand('"/opt/my tools/claude" --version')).not.toContain('--version')
    expect(guardedCommand('git log claude')).toBe('git log claude')
  })

  it('shares folders of the machine, but never the whole home folder', () => {
    expect(sharedFolderPath('~/projects/', '/home/me')).toBe('/home/me/projects')
    for (const folder of ['~', '/', '/home', 'projects', '/srv/../home/me', '/a,b']) {
      expect(() => sharedFolderPath(folder, '/home/me')).toThrow("can't be a shared folder")
    }
  })
})

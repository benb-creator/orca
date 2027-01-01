import { mkdtempSync, rmSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  holdsHomeFolder,
  orcaAppDataPath,
  orcaSettingsDirectory,
  readOrcaFolder,
  saveOrcaFolder
} from '#shared/app-lifecycle/orca-folder'
import { getDefaultSettings } from '#shared/orca-profiles/constants'
import { getUserKeybindingsPath } from '../keybindings/keybinding-file'
import { defaultProjectsDirectory } from '../runtime/repositories/default-create-project-parent'
import { resolveSettingsFilePath } from '../settings-file/settings-file-path'
import { orcaFolder, orcaUserDir } from './orca-folder'

// A real computer, not a container.
vi.mock('./container-only', () => ({ runsInContainer: () => false }))

describe('the folder the user picks', () => {
  let settings: string
  beforeEach(() => {
    settings = mkdtempSync(join(tmpdir(), 'orca-folder-'))
  })
  afterEach(() => {
    vi.unstubAllEnvs()
    rmSync(settings, { recursive: true, force: true })
  })

  it('is asked for until it is saved, and only its name lies in the home folder', () => {
    expect(readOrcaFolder(settings)).toBeNull()
    saveOrcaFolder('/data/orca', settings)
    expect(readOrcaFolder(settings)).toBe('/data/orca')
    expect(orcaSettingsDirectory('linux', '/home/ada', {})).toBe('/home/ada/.config/orca')
  })

  it('holds everything else, so nothing else is made in the home folder', () => {
    vi.stubEnv('ORCA_USER_DATA_PATH', orcaAppDataPath('/data/orca'))
    expect(orcaFolder()).toBe('/data/orca')
    for (const path of [
      orcaUserDir(),
      defaultProjectsDirectory(),
      getDefaultSettings(orcaFolder()).workspaceDir,
      getUserKeybindingsPath(homedir()),
      resolveSettingsFilePath(orcaAppDataPath('/data/orca'))
    ]) {
      expect(path).toMatch(/^\/data\/orca\/(app-data|projects|workspaces)/)
    }
  })

  it('is never the home folder itself or one above it, but may lie inside', () => {
    expect(holdsHomeFolder('/home/ada', '/home/ada')).toBe(true)
    expect(holdsHomeFolder('/home', '/home/ada')).toBe(true)
    expect(holdsHomeFolder('/', '/home/ada')).toBe(true)
    expect(holdsHomeFolder('/home/ada/work', '/home/ada')).toBe(false)
    expect(holdsHomeFolder('/home/ad', '/home/ada')).toBe(false)
  })
})

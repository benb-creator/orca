import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve, sep } from 'node:path'

/**
 * The user picks one folder for everything Orca keeps on a computer: its data, downloads, projects
 * and worktrees. The home folder holds nothing but a settings file that names this folder.
 */
const SETTINGS_FILE = 'folder.json'
const APP_DATA = 'app-data'

/** Where this system keeps the settings of an app; the same folder Electron would use. */
export function orcaSettingsDirectory(
  platform: NodeJS.Platform = process.platform,
  home = homedir(),
  env: NodeJS.ProcessEnv = process.env
): string | null {
  if (platform === 'darwin') {
    return join(home, 'Library', 'Application Support', 'orca')
  }
  if (platform === 'win32') {
    return env.APPDATA ? join(env.APPDATA, 'orca') : null
  }
  return join(env.XDG_CONFIG_HOME || join(home, '.config'), 'orca')
}

/** The picked folder; null before the user picked one. */
export function readOrcaFolder(settingsDirectory = orcaSettingsDirectory()): string | null {
  try {
    const saved: unknown = JSON.parse(
      readFileSync(join(settingsDirectory ?? '', SETTINGS_FILE), 'utf8')
    )
    const folder = (saved as { folder?: unknown } | null)?.folder
    return typeof folder === 'string' && isAbsolute(folder) ? folder : null
  } catch {
    return null
  }
}

export function saveOrcaFolder(folder: string, settingsDirectory = orcaSettingsDirectory()): void {
  if (!settingsDirectory) {
    throw new Error('This system names no folder for settings.')
  }
  mkdirSync(settingsDirectory, { recursive: true })
  writeFileSync(join(settingsDirectory, SETTINGS_FILE), `${JSON.stringify({ folder }, null, 2)}\n`)
}

/** The home folder itself, or a folder above it, would fill the home folder with Orca's own. */
export function holdsHomeFolder(folder: string, home = homedir()): boolean {
  const path = resolve(folder)
  return path === resolve(home) || resolve(home).startsWith(path.endsWith(sep) ? path : path + sep)
}

/** Orca's own data, as Electron's "userData": databases, downloads, browser data, caches, logs. */
export function orcaAppDataPath(folder: string): string {
  return join(folder, APP_DATA)
}

/** The picked folder that holds `appDataPath`; a data path set by hand holds everything itself. */
export function orcaFolderOf(appDataPath: string): string {
  const path = resolve(appDataPath)
  return path.endsWith(sep + APP_DATA) ? resolve(path, '..') : path
}

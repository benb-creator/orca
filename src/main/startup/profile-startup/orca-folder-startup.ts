import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, parse } from 'node:path'
import { app, dialog } from 'electron'
import { hasAppEnvironment, setAppEnvironment } from '#shared/app-lifecycle/app-environment'
import {
  holdsHomeFolder,
  orcaAppDataPath,
  readOrcaFolder,
  saveOrcaFolder
} from '#shared/app-lifecycle/orca-folder'
import { errorMessage } from '#shared/errors/error-message'
import { runsInContainer } from '../../containers/container-only'
import { ElectronAppEnvironment } from '../../host/electron-app-environment'
import { prepareEarlyMainUiLanguage, translateMain } from '../../i18n/main-i18n'
import { relaunchWithoutNoNewPrivs } from '../quit/relaunch-without-no-new-privs'
import { getMainE2EConfig } from '../testing/e2e-config'

/** Puts Electron's own data and downloads below the folder the user picked. False while there is none. */
export function useOrcaFolder(): boolean {
  if (!app.isPackaged || runsInContainer() || getMainE2EConfig().userDataDir) {
    return true
  }
  const folder = readOrcaFolder()
  if (folder && existsSync(folder)) {
    app.setPath('userData', makeAppData(folder))
    const downloads = join(folder, 'downloads')
    mkdirSync(downloads, { recursive: true })
    app.setPath('downloads', downloads)
    return true
  }
  // Until the user picks one, Electron must not fill the home folder.
  const temporary = mkdtempSync(join(tmpdir(), 'orca-start-'))
  app.setPath('userData', temporary)
  app.once('quit', () => rmSync(temporary, { recursive: true, force: true }))
  return false
}

/** Asks for the folder, then starts Orca again with it. */
export async function askForOrcaFolder(): Promise<void> {
  if (!hasAppEnvironment()) {
    setAppEnvironment(new ElectronAppEnvironment())
  }
  await app.whenReady()
  await prepareEarlyMainUiLanguage()
  if (await pickOrcaFolder()) {
    relaunchWithoutNoNewPrivs({ args: process.argv.slice(1) })
  }
  app.exit(0)
}

async function pickOrcaFolder(): Promise<boolean> {
  const missing = readOrcaFolder()
  let problem = missing
    ? translateMain('orcaFolder.missing', 'Orca cannot find its folder {{folder}}.', {
        folder: missing
      })
    : ''
  for (;;) {
    const { response } = await dialog.showMessageBox({
      type: problem ? 'warning' : 'info',
      message: problem || translateMain('orcaFolder.title', 'Choose a folder for Orca'),
      detail: translateMain(
        'orcaFolder.detail',
        'Your projects, worktrees, downloads and the data of Orca go there; your home folder gets only a small settings file.'
      ),
      buttons: [
        translateMain('orcaFolder.choose', 'Choose folder…'),
        translateMain('orcaFolder.quit', 'Quit')
      ],
      defaultId: 0,
      cancelId: 1
    })
    if (response !== 0) {
      return false
    }
    const picked = await dialog.showOpenDialog({
      title: translateMain('orcaFolder.title', 'Choose a folder for Orca'),
      // Without this the system opens the home folder.
      defaultPath: parse(process.execPath).root,
      properties: ['openDirectory', 'createDirectory']
    })
    const folder = picked.filePaths[0]
    if (picked.canceled || !folder) {
      continue
    }
    if (holdsHomeFolder(folder)) {
      problem = translateMain(
        'orcaFolder.holdsHome',
        '{{folder}} holds your home folder. Choose or create a folder just for Orca.',
        { folder }
      )
      continue
    }
    try {
      makeAppData(folder)
      saveOrcaFolder(folder)
      return true
    } catch (error) {
      problem = translateMain('orcaFolder.failed', 'Orca cannot use {{folder}}: {{detail}}', {
        folder,
        detail: errorMessage(error)
      })
    }
  }
}

/** Holds logins, so only for this user. */
function makeAppData(folder: string): string {
  const path = orcaAppDataPath(folder)
  mkdirSync(path, { recursive: true, mode: 0o700 })
  return path
}

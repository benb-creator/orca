import { app } from 'electron'

declare const ORCA_UPDATES_OFF: boolean | undefined

/** The release feed is upstream's, whose builds run coding agents directly on the host: this fork never installs them. */
export const canUpdateApp = (): boolean =>
  app.isPackaged && !(typeof ORCA_UPDATES_OFF !== 'undefined' && ORCA_UPDATES_OFF)

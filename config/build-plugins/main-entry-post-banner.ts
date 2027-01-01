import { resolve } from 'node:path'
import type { Rollup } from 'vite'
import { createBootstrapFatalExitBanner } from './bootstrap-fatal-exit-banner'
import { CLI_MAIN_ENTRY_NAMES } from './cli-main-entry-names'
import { createComputerProgramGuardBanner } from './computer-program-guard-banner'
import {
  createInheritedOrcaIdentityDropBanner,
  HOST_ENTRY_FILE_NAMES
} from './inherited-orca-identity-banner'
import { MAIN_BUILD_ENTRY_POINTS } from './main-build-entry-points'

const CLI_ENTRY_NAMES = new Set<string>(CLI_MAIN_ENTRY_NAMES)

// postBanner lands after minification and Rolldown shifts index.js.map past it, keeping crash traces on the right line.
export function createMainEntryPostBanner(
  chunk: Pick<Rollup.RenderedChunk, 'fileName' | 'isEntry' | 'moduleIds' | 'name'>,
  startupDiagnosticsBanner: (chunkName: string) => string
): string {
  const identityDrop = HOST_ENTRY_FILE_NAMES.has(chunk.fileName)
    ? createInheritedOrcaIdentityDropBanner(chunk.fileName)
    : ''
  // Modules that the CLI loads are no processes of the app.
  const programGuard =
    chunk.isEntry && !CLI_ENTRY_NAMES.has(chunk.name) ? createComputerProgramGuardBanner() : ''
  if (chunk.fileName !== 'index.js') {
    // Keeps the entry strict: its own directive counts only as the first statement.
    return programGuard && `"use strict";\n${identityDrop}${programGuard}`
  }
  if (!chunk.moduleIds.some((id) => resolve(id) === MAIN_BUILD_ENTRY_POINTS.index)) {
    throw new Error('Main startup must stay in index.js so __dirname resolves app assets')
  }
  // Source guards run after Rollup’s require prelude, too late to handle missing bootstrap dependencies.
  return identityDrop + programGuard + createBootstrapFatalExitBanner() + startupDiagnosticsBanner(chunk.fileName)
}

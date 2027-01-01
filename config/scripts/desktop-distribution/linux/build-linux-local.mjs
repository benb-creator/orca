#!/usr/bin/env node

import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { delimiter, join, resolve } from 'node:path'
import { buildContainerServer } from '../../orcad-distribution/container-server/build-container-server.mjs'

const SUPPORTED_ARCHES = new Set(['x64', 'arm64'])
const PROJECT_DIR = resolve(import.meta.dirname, '../../../..')

/** Select the local Linux package architecture without relying on builder defaults. */
export function resolveLinuxBuildArch({
  platform = process.platform,
  hostArch = process.arch,
  requestedArch = process.env.ORCA_LINUX_BUILD_ARCH
} = {}) {
  const arch = requestedArch ?? (platform === 'linux' ? hostArch : 'x64')
  if (!SUPPORTED_ARCHES.has(arch)) {
    throw new Error(
      `Unsupported Linux build architecture: ${arch}. Use ORCA_LINUX_BUILD_ARCH=x64|arm64.`
    )
  }
  return arch
}

export function buildLinuxElectronBuilderArgs(arch, extraArgs = []) {
  if (!SUPPORTED_ARCHES.has(arch)) {
    throw new Error(`Unsupported Linux build architecture: ${arch}`)
  }
  return [
    'exec',
    'electron-builder',
    '--config',
    'config/electron-builder.config.cjs',
    '--linux',
    'AppImage',
    'pacman',
    `--${arch}`,
    ...extraArgs
  ]
}

export function runLocalLinuxBuild({
  arch = resolveLinuxBuildArch(),
  extraArgs = [],
  environment = process.env,
  execFile = execFileSync,
  platform = process.platform,
  cwd = PROJECT_DIR
} = {}) {
  const env = { ...environment }
  if (arch === 'arm64') {
    env.ORCA_LINUX_ARM64_RELEASE = '1'
  } else {
    delete env.ORCA_LINUX_ARM64_RELEASE
  }
  const pnpm = platform === 'win32' ? 'pnpm.cmd' : 'pnpm'
  execFile(pnpm, buildLinuxElectronBuilderArgs(arch, extraArgs), {
    cwd,
    env,
    stdio: 'inherit'
  })
}

/**
 * npm leaves pnpm as a script without a "#!" line when it runs no install scripts. A shell starts
 * it, but Node can fail with ENOEXEC, here and in electron-builder; both then find this wrapper.
 */
export function withStartablePnpm(env, { start = spawnSync, projectDir = PROJECT_DIR } = {}) {
  if (start('pnpm', ['--version'], { cwd: projectDir, env }).error?.code !== 'ENOEXEC') {
    return env
  }
  const directory = join(projectDir, 'node_modules', '.cache', 'orca-pnpm')
  const path = `'${env.PATH.replaceAll("'", "'\\''")}'`
  mkdirSync(directory, { recursive: true })
  writeFileSync(join(directory, 'pnpm'), `#!/bin/sh\nPATH=${path}\nexport PATH\nexec pnpm "$@"\n`, {
    mode: 0o755
  })
  return { ...env, PATH: `${directory}${delimiter}${env.PATH}` }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const server = await buildContainerServer()
  runLocalLinuxBuild({
    extraArgs: process.argv.slice(2),
    environment: withStartablePnpm({ ...process.env, ...server })
  })
}

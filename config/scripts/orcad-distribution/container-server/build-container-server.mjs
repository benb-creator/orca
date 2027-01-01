#!/usr/bin/env node
// Builds the server that runs inside Orca's containers, for packages built on your own machine.
// The Linux parts compile in the same image as upstream's release lane (node-server-tests.yml,
// linux_glibc_floor), so the result doesn't depend on the C library of this machine.
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, realpathSync } from 'node:fs'
import { delimiter, dirname, join, relative, resolve, sep } from 'node:path'
import { ensurePinnedNodeExecutable } from '../prebuilds/pinned-node-downloads.mjs'

const ROOT = resolve(import.meta.dirname, '../../../..')
const SOURCE_ENTRIES = ['package.json', 'config', 'native', 'src', 'resources']

const ARCHES = {
  x64: {
    platform: 'linux/amd64',
    image:
      'quay.io/pypa/manylinux_2_28_x86_64@sha256:407f771c51a2c3e83ebe5a7970b4289ead3a6db21d9b9c089168775cad11d328'
  },
  arm64: {
    platform: 'linux/arm64',
    image:
      'quay.io/pypa/manylinux_2_28_aarch64@sha256:c22ffd129ac99a8a42d1f2c2f4e88a9089288dd9ee987a7092da1c7dc48f27a9'
  }
}

// Works on a copy: compiler output of this machine must not mix with that of the image.
const BUILD_SCRIPT = `
set -eu
mkdir -p "$HOME" /tmp/build/out
cd "$ORCA_SOURCE"
tar -c --exclude=node_modules --exclude=.build --exclude=target ${SOURCE_ENTRIES.join(' ')} | tar -x -C /tmp/build
cd /tmp/build
ln -s "$ORCA_SOURCE/node_modules" node_modules
export PATH="$HOME/.cargo/bin:$PATH"
if ! command -v rustup >/dev/null 2>&1; then
  curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain none
fi
(cd native && rustup toolchain install && rustup target add "$(uname -m)-unknown-linux-musl")
build="node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON config/scripts/orcad-distribution/prebuilds/build-orcad-prebuilds.mjs"
$build
$build --require-slots "$ORCA_SLOT"
mkdir -p "$ORCA_SOURCE/out/orcad-prebuilds"
rm -rf "$ORCA_SOURCE/out/orcad-prebuilds/$ORCA_SLOT"
cp -R out/orcad-prebuilds/. "$ORCA_SOURCE/out/orcad-prebuilds/"
`

// Docker on a Mac builds for both; Linux needs qemu-user-static-binfmt for the other type.
const DEFAULT_ARCHES = process.platform === 'darwin' ? 'x64,arm64' : process.arch

/** The processor types of the machines to support; `ORCA_SERVER_ARCHES=x64,arm64` for both. */
function containerServerArches() {
  const arches = (process.env.ORCA_SERVER_ARCHES ?? DEFAULT_ARCHES).split(',').filter(Boolean)
  const unknown = arches.filter((arch) => !Object.hasOwn(ARCHES, arch))
  if (arches.length === 0 || unknown.length > 0) {
    throw new Error(`ORCA_SERVER_ARCHES needs x64, arm64 or both; got ${arches.join(',')}`)
  }
  return [...new Set(arches)]
}

/** pnpm may link packages from its store outside the checkout; the image needs that folder too. */
function packageStores() {
  const stores = new Set()
  for (const name of ['node-pty', 'node-gyp', 'node-addon-api']) {
    const link = join(ROOT, 'node_modules', name)
    if (!existsSync(link)) {
      continue
    }
    const path = realpathSync(link)
    if (relative(ROOT, path).startsWith('..')) {
      const links = path.split(sep).lastIndexOf('links')
      stores.add(links > 0 ? path.split(sep).slice(0, links).join(sep) : dirname(path))
    }
  }
  return [...stores]
}

const buildHome = (arch) => join(ROOT, 'out', 'container-server-build', arch)

/** Packaging compiles Rust on this computer: with the Rust the image just put into the checkout. */
function rustOfImage() {
  const home = buildHome(process.arch)
  const bin = join(home, '.cargo', 'bin')
  return process.platform === 'linux' && existsSync(join(bin, 'cargo'))
    ? {
        CARGO_HOME: join(home, '.cargo'),
        RUSTUP_HOME: join(home, '.rustup'),
        PATH: `${bin}${delimiter}${process.env.PATH ?? ''}`
      }
    : {}
}

function docker(args) {
  try {
    execFileSync('docker', args, { cwd: ROOT, stdio: 'inherit' })
  } catch (error) {
    throw new Error(
      'Could not build the server for the containers. Is Docker running, and may you use it? `docker run --rm hello-world` shows it.',
      { cause: error }
    )
  }
}

async function buildSlot(arch) {
  const slot = `linux-${arch}-glibc`
  const { platform, image } = ARCHES[arch]
  const node = await ensurePinnedNodeExecutable({ target: slot })
  const home = buildHome(arch)
  mkdirSync(home, { recursive: true })
  const readOnly = packageStores().flatMap((path) => ['-v', `${path}:${path}:ro`])
  docker([
    'run',
    '--rm',
    '--init',
    `--platform=${platform}`,
    `--user=${process.getuid()}:${process.getgid()}`,
    '-v',
    `${ROOT}:${ROOT}`,
    ...readOnly,
    '-v',
    `${node}:/usr/local/bin/node:ro`,
    ...Object.entries({
      HOME: home,
      ORCA_SOURCE: ROOT,
      ORCA_SLOT: slot,
      ORCA_BACKGROUND_LAUNCH: '1',
      ORCA_NODE_RUNTIME_CACHE_DIR: join(ROOT, 'out', 'node-runtime-cache'),
      CC: 'gcc',
      CXX: 'g++',
      PYTHON: '/opt/python/cp312-cp312/bin/python3'
    }).flatMap(([name, value]) => ['-e', `${name}=${value}`]),
    image,
    'bash',
    '-c',
    BUILD_SCRIPT
  ])
  return slot
}

/** Returns the environment that packaging needs to include exactly this server. */
export async function buildContainerServer() {
  const slots = []
  for (const arch of containerServerArches()) {
    slots.push(await buildSlot(arch))
  }
  const targets = slots.join(',')
  execFileSync(
    process.execPath,
    [
      '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON',
      join(ROOT, 'config/scripts/orcad-distribution/template/build-orcad-template.mjs'),
      '--targets',
      targets
    ],
    { cwd: ROOT, stdio: 'inherit' }
  )
  return {
    ...rustOfImage(),
    ORCA_REQUIRE_ORCAD_TEMPLATE: '1',
    ORCA_ORCAD_TEMPLATE_TARGETS: targets
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  await buildContainerServer()
}

import {
  CONTAINER_MARKER_PATH,
  CONTAINER_NAME_VARIABLE,
  ON_THIS_COMPUTER_VARIABLE
} from '../../src/shared/containers/container-marker'
import { ORCA_DISABLE_BUN_AOT_RUNTIME_ENV } from '../../src/shared/runtime/desktop-bun-aot-runtime'

// All that Orca may start on a real computer besides itself. Everything else belongs in a container.
const PROGRAMS = {
  connections: 'ssh scp sftp ssh-add ssh-agent ssh-keygen',
  systemState:
    'ps lsof df du id uname getconf getent getfacl hostname ldd loginctl prlimit stty which fc-list',
  desktop:
    'dbus-send gdbus busctl systemctl systemd-inhibit secret-tool kwallet-query xdg-open wl-copy xclip',
  files: 'cat chmod cp kill pkill sleep tar unzip',
  mac: 'open osascript security sysctl sw_vers codesign launchctl diskutil ioreg vm_stat memory_pressure top caffeinate plutil defaults scutil sample chflags bioutil xattr mount stat log system_profiler netstat',
  windows: 'powershell taskkill tasklist reg where netsh icacls'
}

// Only to tell whether they are there; they do no work on the computer.
const QUESTIONS = {
  git: ['--version'],
  gh: ['--version', 'auth status'],
  glab: ['--version', 'auth status'],
  'systemd-run': ['--version']
}

// They start another program, which has to be Orca itself.
const WRAPPERS = ['nice', 'systemd-run', 'orca-provider-exec']

/**
 * First code of every built process of the app: outside a container it can start no other programs
 * than these, however Orca or a part of it tries. A start that must be there, such as Docker's,
 * says so in its environment. It is a banner because an import would run after other modules
 * already hold the unguarded functions, and because worker threads have functions of their own.
 */
export function createComputerProgramGuardBanner(): string {
  return `
;(() => {
  const env = process.env
  if (env[${JSON.stringify(CONTAINER_NAME_VARIABLE)}] || require('node:fs').existsSync(${JSON.stringify(CONTAINER_MARKER_PATH)})) return
  delete env[${JSON.stringify(ON_THIS_COMPUTER_VARIABLE)}]
  // Orca would download this helper program by itself.
  env[${JSON.stringify(ORCA_DISABLE_BUN_AOT_RUNTIME_ENV)}] = '1'
  const { basename, dirname, join, sep } = require('node:path')
  const childProcess = require('node:child_process')
  const programs = new Set(${JSON.stringify(Object.values(PROGRAMS).join(' '))}.split(' '))
  const questions = ${JSON.stringify(QUESTIONS)}
  const wrappers = ${JSON.stringify(WRAPPERS)}
  const resources = (process.resourcesPath || join(dirname(process.execPath), 'resources')) + sep
  const nameOf = (program) => basename(program.replaceAll('\\\\', '/')).replace(/\\.(exe|cmd|bat|ps1)$/i, '').toLowerCase()
  const isOrca = (program) =>
    program === process.execPath || program === env.APPIMAGE || program.startsWith(resources) || /^orca\\b/.test(nameOf(program))
  const reported = new Set()
  const allows = (program, rest, isCommand) => {
    const options = rest.find((value) => value && typeof value === 'object' && !Array.isArray(value))
    if (options?.env?.[${JSON.stringify(ON_THIS_COMPUTER_VARIABLE)}]) return true
    if (isCommand || options?.shell) return false
    const args = Array.isArray(rest[0]) ? rest[0] : []
    const name = nameOf(program)
    if (Object.hasOwn(questions, name) && questions[name].includes(args.join(' '))) return true
    if (wrappers.includes(name)) {
      return args.some((arg) => typeof arg === 'string' && !wrappers.includes(nameOf(arg)) && isOrca(arg))
    }
    return isOrca(program) || programs.has(name)
  }
  const guard = (call, isCommand) =>
    function (program, ...rest) {
      if (typeof program !== 'string' || allows(program, rest, isCommand)) return call.call(this, program, ...rest)
      const name = isCommand ? 'a shell command' : nameOf(program)
      if (!reported.has(name)) {
        reported.add(name)
        console.warn('[containers] Not started on this computer: ' + name)
      }
      // A missing program fails like one that isn't installed, which every caller handles.
      return call.call(this, '/orca-starts-programs-only-in-containers', ...rest)
    }
  const custom = require('node:util').promisify.custom
  for (const name of ['spawn', 'spawnSync', 'execFile', 'execFileSync', 'exec', 'execSync']) {
    const original = childProcess[name]
    const guarded = guard(original, name.startsWith('exec') && !name.startsWith('execFile'))
    if (original[custom]) Object.defineProperty(guarded, custom, { value: guard(original[custom], name === 'exec') })
    childProcess[name] = guarded
  }
  require('node:module').syncBuiltinESMExports()
})();
`
}

import { createHash } from 'node:crypto'
import { CONTAINER_MARKER_PATH } from '#shared/containers/container-marker'

/** Proves that the container finished its own setup; removed at each start, before the setup runs. */
export const CONTAINER_READY_PATH = '/run/orca-ready'
export const CONTAINER_HOST_KEY_PATH = '/etc/ssh/ssh_host_ed25519_key.pub'
export const CONTAINER_AUTHORIZE_PROGRAM = 'orca-container-authorize'
export const CONTAINER_AGENTS_PROGRAM = 'orca-container-agents'

// Runs as root at every container start. It must stay repeatable.
const INIT_SCRIPT = String.raw`#!/bin/sh
set -eu
umask 022
rm -f ${CONTAINER_READY_PATH}
mkdir -p /run/sshd /etc/ssh/authorized_keys

getent group "$ORCA_GID" >/dev/null || groupadd -g "$ORCA_GID" orca
name=$(getent passwd "$ORCA_UID" | cut -d: -f1)
if [ -z "$name" ]; then
  name=$ORCA_USER
  if getent passwd "$name" >/dev/null || ! printf %s "$name" | grep -Eq '^[a-z_][a-z0-9_-]{0,31}$'; then
    name=orca
  fi
  useradd -M -d "$ORCA_HOME" -s /bin/bash -u "$ORCA_UID" -g "$ORCA_GID" "$name"
fi
# sshd refuses an account whose password field is locked; "*" has no password either.
usermod -p '*' "$name"
printf '%s ALL=(ALL) NOPASSWD:ALL\n' "$name" > /etc/sudoers.d/orca
chmod 440 /etc/sudoers.d/orca

mkdir -p "$ORCA_HOME"
chown "$ORCA_UID:$ORCA_GID" "$ORCA_HOME"
# Docker creates the parents of a shared folder inside the home volume as root.
printf '%s\n' "$ORCA_FOLDERS" | while IFS= read -r folder; do
  parent=$(dirname "$folder")
  while case "$parent" in "$ORCA_HOME"/*) true ;; *) false ;; esac; do
    chown "$ORCA_UID:$ORCA_GID" "$parent"
    parent=$(dirname "$parent")
  done
done
[ -e "$ORCA_HOME/.bashrc" ] ||
  setpriv --reuid "$ORCA_UID" --regid "$ORCA_GID" --clear-groups cp -rT /etc/skel "$ORCA_HOME"

path="$ORCA_HOME/.local/bin:$ORCA_HOME/.npm-global/bin"
{
  printf 'export NPM_CONFIG_PREFIX="%s/.npm-global"\n' "$ORCA_HOME"
  printf 'export PATH="%s:$PATH"\n' "$path"
} > /etc/profile.d/orca.sh
{
  echo 'PermitRootLogin no'
  echo 'PasswordAuthentication no'
  echo 'KbdInteractiveAuthentication no'
  echo 'UsePAM no'
  echo 'AuthorizedKeysFile /etc/ssh/authorized_keys/%u'
  echo 'AllowTcpForwarding yes'
  echo 'AllowStreamLocalForwarding yes'
  echo 'X11Forwarding no'
  echo 'PrintMotd no'
  echo 'PrintLastLog no'
  echo 'MaxSessions 256'
  echo 'Subsystem sftp internal-sftp'
  printf 'SetEnv "PATH=%s:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"' "$path"
  printf ' "NPM_CONFIG_PREFIX=%s/.npm-global" LANG=C.UTF-8' "$ORCA_HOME"
  printf ' "ORCA_FOLDER=%s"' "$ORCA_FOLDER"
  [ -z "$ORCA_TZ" ] || printf ' "TZ=%s"' "$ORCA_TZ"
  echo
} > /etc/ssh/sshd_config
ssh-keygen -A >/dev/null

[ -z "$ORCA_GIT_NAME" ] || git config --system user.name "$ORCA_GIT_NAME"
[ -z "$ORCA_GIT_EMAIL" ] || git config --system user.email "$ORCA_GIT_EMAIL"

printf 'user=%s\nmachine=%s\n' "$name" "$ORCA_MACHINE" > ${CONTAINER_MARKER_PATH}
touch ${CONTAINER_READY_PATH}
exec sleep infinity
`

const AUTHORIZE_SCRIPT = String.raw`#!/bin/sh
set -eu
name=$(sed -n 's/^user=//p' ${CONTAINER_MARKER_PATH})
file=/etc/ssh/authorized_keys/$name
touch "$file"
grep -qxF "$1" "$file" || printf '%s\n' "$1" >> "$file"
`

// Runs as the user. Only once: an agent removed later must stay away. All others install from Orca's own button.
const AGENTS_SCRIPT = String.raw`#!/bin/sh
set -eu
installed="$HOME/.orca-agents-installed"
[ ! -e "$installed" ] || exit 0
. /etc/profile.d/orca.sh
npm install -g --no-fund --no-audit --allow-scripts=@anthropic-ai/claude-code,opencode-ai \
  @anthropic-ai/claude-code @openai/codex opencode-ai
touch "$installed"
`

// sshd listens nowhere: Orca starts one "sshd -i" per connection, on the pipe of "docker exec".
const PACKAGES = [
  'bash-completion',
  'fd-find',
  'fish',
  'gh',
  'git-lfs',
  'iproute2',
  'jq',
  'less',
  'lsof',
  'nano',
  'openssh-server',
  'procps',
  'python3-pip',
  'python3-venv',
  'ripgrep',
  'rsync',
  'sudo',
  'tmux',
  'tzdata',
  'unzip',
  'vim-tiny',
  'zip',
  'zsh'
]

function installScript(path: string, script: string): string {
  // Inline, because "docker build -" gets this file alone and has nothing to copy from.
  const encoded = Buffer.from(script).toString('base64')
  return `RUN echo ${encoded} | base64 -d > ${path} && chmod 755 ${path}`
}

export const CONTAINER_DOCKERFILE = [
  'FROM node:24-trixie',
  `RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ${PACKAGES.join(' ')} && rm -rf /var/lib/apt/lists/* /etc/ssh/ssh_host_*`,
  // The image's own "node" account would take the usual first user id.
  'RUN userdel -r node',
  `RUN echo orca > ${CONTAINER_MARKER_PATH}`,
  installScript('/usr/local/bin/orca-container-init', INIT_SCRIPT),
  installScript(`/usr/local/bin/${CONTAINER_AUTHORIZE_PROGRAM}`, AUTHORIZE_SCRIPT),
  installScript(`/usr/local/bin/${CONTAINER_AGENTS_PROGRAM}`, AGENTS_SCRIPT),
  'CMD ["/usr/local/bin/orca-container-init"]',
  ''
].join('\n')

export const CONTAINER_IMAGE_TAG = `orca-container:${createHash('sha256')
  .update(CONTAINER_DOCKERFILE)
  .digest('hex')
  .slice(0, 12)}`

import { CONTAINER_MARKER_PATH } from '#shared/containers/container-marker'
import { quotePosixShell } from '#shared/shell/launch/shell-argument-quoting'
import {
  CONTAINER_AGENTS_PROGRAM,
  CONTAINER_AUTHORIZE_PROGRAM,
  CONTAINER_HOST_KEY_PATH,
  CONTAINER_READY_PATH
} from './container-image'

// A login over SSH and an app started from the desktop often lack the folders Docker lives in on a Mac.
export const PATH_LINE =
  'PATH="$PATH:/usr/local/bin:/opt/homebrew/bin:$HOME/.docker/bin:/Applications/Docker.app/Contents/Resources/bin:/usr/sbin:/sbin"; export PATH'

// "sg" lends the docker group to a login that is older than its membership.
export const DOCKER_FUNCTION = String.raw`quote() { for a in "$@"; do printf "'%s' " "$(printf %s "$a" | sed "s/'/'\\\\''/g")"; done; }
dk() { if [ "$ORCA_SG" = 1 ]; then sg docker -c "$(quote docker "$@")"; else docker "$@"; fi; }`

/** Prints key=value lines about the machine and the state of its Docker. */
export const PROBE_SCRIPT = String.raw`${PATH_LINE}
user=$(id -un)
echo "os=$(uname -s)"
echo "user=$user"
echo "uid=$(id -u)"
echo "gid=$(id -g)"
echo "home=$HOME"
echo "machine=$(uname -n | cut -d. -f1)"
echo "timezone=$(readlink /etc/localtime 2>/dev/null | sed -n 's#.*/zoneinfo/##p')"
echo "gitName=$(git config --global user.name 2>/dev/null)"
echo "gitEmail=$(git config --global user.email 2>/dev/null)"
docker=ok
sg=0
if ! command -v docker >/dev/null 2>&1; then
  docker=missing
elif ! why=$(docker version --format '{{.Server.Version}}' 2>&1); then
  docker=stopped
  case "$why" in *[Pp]ermission\ denied*)
    docker=denied
    if id -nG "$user" | tr ' ' '\n' | grep -qx docker && sg docker -c 'docker version' >/dev/null 2>&1; then
      docker=ok
      sg=1
    fi ;;
  esac
fi
echo "docker=$docker"
echo "sg=$sg"
if [ "$(id -u)" = 0 ]; then root=self
elif ! command -v sudo >/dev/null 2>&1; then root=none
elif sudo -n true 2>/dev/null; then root=free
else root=password
fi
echo "root=$root"
`

/** The line that proves sudo let the script in. */
export const ROOT_GRANTED = 'orca-root-granted'

/** Runs as root on Linux: installs Docker if it is missing, starts it, and lets the user use it. */
export const LINUX_DOCKER_SCRIPT = String.raw`echo ${ROOT_GRANTED}
set -e
if ! command -v docker >/dev/null 2>&1; then
  if command -v pacman >/dev/null 2>&1; then
    pacman -S --needed --noconfirm docker docker-buildx
  elif command -v apt-get >/dev/null 2>&1; then
    export DEBIAN_FRONTEND=noninteractive
    apt-get update
    apt-get install -y docker.io
    apt-get install -y docker-buildx || true
  elif command -v dnf >/dev/null 2>&1; then
    dnf install -y moby-engine docker-buildx || dnf install -y docker
  elif command -v zypper >/dev/null 2>&1; then
    zypper --non-interactive install docker docker-buildx
  elif command -v apk >/dev/null 2>&1; then
    apk add docker docker-cli-buildx
  else
    echo "Orca does not know how to install Docker on this system. Please install it yourself." >&2
    exit 1
  fi
fi
if command -v systemctl >/dev/null 2>&1; then
  systemctl enable --now docker
elif command -v rc-update >/dev/null 2>&1; then
  rc-update add docker default
  rc-service docker start
else
  service docker start
fi
getent group docker >/dev/null || groupadd docker
[ "$ORCA_USER" = root ] || usermod -aG docker "$ORCA_USER" || addgroup "$ORCA_USER" docker
`

/** A Mac has no Docker of its own; Colima is the one Homebrew can install without a window. */
export const MAC_DOCKER_SCRIPT = String.raw`${PATH_LINE}
set -e
if ! command -v docker >/dev/null 2>&1; then
  if ! command -v brew >/dev/null 2>&1; then
    echo "Please install Docker Desktop, OrbStack or Homebrew on this Mac." >&2
    exit 1
  fi
  brew install docker docker-buildx colima
fi
if docker version >/dev/null 2>&1; then exit 0; fi
if command -v colima >/dev/null 2>&1; then
  colima start
else
  open -ga Docker || open -ga OrbStack
  i=0
  until docker version >/dev/null 2>&1; do
    i=$((i + 1))
    if [ $i -gt 60 ]; then
      echo "Docker is installed but does not start. Please start it yourself." >&2
      exit 1
    fi
    sleep 1
  done
fi
`

/**
 * Creates or starts the container; stdin is the Dockerfile. A container whose mounts lack a wanted
 * folder is made again with all old and new folders; its home folder is a volume and stays.
 */
export const CONTAINER_SCRIPT = String.raw`${PATH_LINE}
set -e
${DOCKER_FUNCTION}
old=
exists=0
if dk container inspect "$ORCA_CONTAINER" >/dev/null 2>&1; then
  old=$(dk container inspect -f '{{range .Mounts}}{{if eq .Type "bind"}}{{println .Destination}}{{end}}{{end}}' "$ORCA_CONTAINER")
  exists=1
fi
nl='
'
printf '%s\n' "$ORCA_OWN_FOLDERS" | while IFS= read -r folder; do
  if [ ! -d "$folder" ]; then
    mkdir -p "$folder"
    [ "$(id -u)" != 0 ] || chown "$ORCA_UID:$ORCA_GID" "$folder"
  fi
done
all=$(printf '%s\n%s\n' "$old" "$ORCA_FOLDERS" | sed '/^$/d' | sort -u)
if [ "$exists" = 1 ] && [ "$all" != "$(printf '%s\n' "$old" | sed '/^$/d' | sort -u)" ]; then
  dk rm -f "$ORCA_CONTAINER" >/dev/null
  exists=0
fi
if [ "$exists" != 1 ]; then
  if dk image inspect "$ORCA_IMAGE" >/dev/null 2>&1; then cat >/dev/null
  else dk build -t "$ORCA_IMAGE" - >&2
  fi
  set --
  saved=$IFS; IFS=$nl; set -f
  for folder in $all; do
    if [ ! -d "$folder" ]; then
      echo "The shared folder $folder does not exist on $ORCA_MACHINE." >&2
      exit 1
    fi
    set -- "$@" --mount "type=bind,source=$folder,target=$folder"
  done
  IFS=$saved; set +f
  dk run -d --name "$ORCA_CONTAINER" --hostname "$ORCA_HOSTNAME" --init --restart unless-stopped \
    --shm-size 1g --security-opt label=disable -e "ORCA_USER=$ORCA_USER" -e "ORCA_UID=$ORCA_UID" -e "ORCA_GID=$ORCA_GID" \
    -e "ORCA_HOME=$ORCA_HOME" -e "ORCA_FOLDER=$ORCA_FOLDER" -e "ORCA_FOLDERS=$all" -e "ORCA_MACHINE=$ORCA_MACHINE" \
    -e "ORCA_TZ=$ORCA_TZ" -e "ORCA_GIT_NAME=$ORCA_GIT_NAME" -e "ORCA_GIT_EMAIL=$ORCA_GIT_EMAIL" \
    --mount "type=volume,source=$ORCA_CONTAINER-home,target=$ORCA_HOME" "$@" "$ORCA_IMAGE" >/dev/null
else
  cat >/dev/null
  dk start "$ORCA_CONTAINER" >/dev/null
fi
i=0
until dk exec "$ORCA_CONTAINER" test -e ${CONTAINER_READY_PATH} 2>/dev/null; do
  i=$((i + 1))
  if [ $i -gt 60 ]; then
    echo "The container $ORCA_CONTAINER does not start:" >&2
    dk logs --tail 20 "$ORCA_CONTAINER" >&2
    exit 1
  fi
  sleep 0.5
done
dk exec "$ORCA_CONTAINER" ${CONTAINER_AUTHORIZE_PROGRAM} "$ORCA_PUBLIC_KEY"
dk exec -u "$ORCA_UID:$ORCA_GID" -e "HOME=$ORCA_HOME" -w "$ORCA_HOME" "$ORCA_CONTAINER" ${CONTAINER_AGENTS_PROGRAM} >&2 ||
  echo "The coding agents could not be installed in $ORCA_CONTAINER; Orca tries again at the next connection." >&2
dk exec "$ORCA_CONTAINER" cat ${CONTAINER_MARKER_PATH}
echo "hostKey=$(dk exec "$ORCA_CONTAINER" cat ${CONTAINER_HOST_KEY_PATH})"
`

/** One SSH connection to the container: sshd talks over this command's own stdin and stdout. */
export function containerPipeCommand(container: string, needsGroup: boolean): string {
  const name = quotePosixShell(container)
  // Restarting here lets a reconnect survive a container somebody stopped.
  return pipeCommand(
    `docker start ${name} >/dev/null 2>&1; exec docker exec -i -u 0 ${name} /usr/sbin/sshd -i`,
    needsGroup
  )
}

export function pipeCommand(docker: string, needsGroup: boolean): string {
  return `${PATH_LINE}; ${needsGroup ? `exec sg docker -c ${quotePosixShell(docker)}` : docker}`
}

/** Variables for a script, so that no value is ever read as shell code. */
export function withVariables(variables: Record<string, string>, script: string): string {
  return Object.entries(variables)
    .map(([name, value]) => `${name}=${quotePosixShell(value)}\n`)
    .join('')
    .concat(script)
}

export function parseKeyValueLines(output: string): Record<string, string> {
  const values: Record<string, string> = {}
  for (const line of output.split(/\r?\n/)) {
    const at = line.indexOf('=')
    if (at > 0) {
      values[line.slice(0, at)] = line.slice(at + 1)
    }
  }
  return values
}

import { CONTAINER_MARKER_PATH } from '#shared/containers/container-marker'
import { DOCKER_FUNCTION, PATH_LINE } from './container-machine-scripts'

/**
 * Runs in a container and prints the account its Claude Code sessions belong to: the one the
 * processes run as, else the configured one. Prints nothing where there is no Claude Code.
 */
export const CLAUDE_ACCOUNT_SCRIPT = String.raw`[ ! -e ${CONTAINER_MARKER_PATH} ] || exit 0
uid=
for file in $(grep -l claude /proc/[0-9]*/cmdline 2>/dev/null); do
  tr '\0' '\n' < "$file" 2>/dev/null | head -n 2 | grep -Eq '(^|/)claude(\.exe)?$|/claude-code/' || continue
  uid=$(sed -n 's/^Uid:[[:space:]]*\([0-9]*\).*/\1/p' "$(dirname "$file")/status" 2>/dev/null)
  [ -z "$uid" ] || [ "$uid" = 0 ] || break
done
if [ -z "$uid" ]; then
  command -v claude >/dev/null 2>&1 || [ -x "$HOME/.local/bin/claude" ] || exit 0
  uid=$(id -u)
fi
echo "uid=$uid"
sed -n "s/^\([^:]*\):[^:]*:$uid:[^:]*:[^:]*:\([^:]*\):.*/user=\1\nhome=\2/p" /etc/passwd | head -n 2
`

/** Prints the name of each running container with Claude Code for an ordinary account. */
export const FIND_CLAUDE_SCRIPT = String.raw`${PATH_LINE}
${DOCKER_FUNCTION}
dk ps --filter status=running --format '{{.Names}}' | {
  while IFS= read -r name; do
    {
      account=$(dk exec "$name" sh -c "$ORCA_ACCOUNT_SCRIPT" </dev/null 2>/dev/null)
      case "$account" in
        "uid=0"*) ;;
        *user=*) echo "$name" ;;
      esac
    } &
  done
  wait
} | sort
`

/** Prints key=value lines about a container that is not Orca's. It is only looked at. */
export const INSPECT_CONTAINER_SCRIPT = String.raw`${PATH_LINE}
${DOCKER_FUNCTION}
dk container inspect -f 'id={{.Id}}
status={{.State.Status}}
directory={{.Config.WorkingDir}}
{{range .Mounts}}{{if eq .Type "bind"}}mount={{.Source}}{{"\t"}}{{.Destination}}
{{end}}{{end}}' "$ORCA_CONTAINER" || exit 1
dk exec "$ORCA_CONTAINER" sh -c "$ORCA_ACCOUNT_SCRIPT" </dev/null
exit 0
`

/** Runs the script for the inside as the account that owns the sessions. */
export const ENTER_CONTAINER_SCRIPT = String.raw`${PATH_LINE}
${DOCKER_FUNCTION}
dk exec -u "$ORCA_USER" "$ORCA_CONTAINER" sh -c "$ORCA_INSIDE_SCRIPT" </dev/null
`

/** Makes the folder where it is missing, and prints it or what is wrong with it. */
export const FOLDER_SCRIPT = String.raw`folder=$ORCA_FOLDER
[ -d "$folder" ] || [ -z "$ORCA_MOUNTED_FOLDER" ] || folder=$ORCA_MOUNTED_FOLDER
if [ ! -d "$folder" ] && ! mkdir -p "$folder" 2>/dev/null; then echo problem=missing
elif [ ! -w "$folder" ]; then echo problem=locked
else echo "folder=$folder"
fi
`

/** Orca's own files in somebody else's container. */
const SSHD_FOLDER = '.orca-sshd'

/**
 * Prepares an SSH server that serves only its own account, so it needs no root, and that only
 * "docker exec" starts. Where sshd is missing, it is unpacked into Orca's folder, not installed.
 */
export const PREPARE_SSHD_SCRIPT = String.raw`set -e
umask 077
[ -w "$HOME" ] || HOME=$ORCA_HOME
export HOME
dir="$HOME/${SSHD_FOLDER}"
mkdir -p "$dir" || exit 1
find_sshd() {
  for sshd in /usr/sbin/sshd /usr/local/sbin/sshd "$dir/root/usr/sbin/sshd"; do
    [ ! -x "$sshd" ] || return 0
  done
  return 1
}
unpack_sshd() {
  work="$dir/download"
  rm -rf "$work" "$dir/root"
  mkdir -p "$work/lists/partial" "$work/archives/partial" "$work/root" && cd "$work" || return 1
  apt() { apt-get -qq -o "Dir::State::lists=$work/lists" -o "Dir::Cache=$work" -o "Dir::Cache::archives=$work/archives" "$@"; }
  apt update >&2 || return 1
  packages=$(apt -s --no-install-recommends install openssh-server | sed -n 's/^Inst \([^ ]*\).*/\1/p')
  [ -n "$packages" ] && apt download $packages >&2 || return 1
  for package in *.deb; do dpkg -x "$package" "$work/root" || return 1; done
  mv "$work/root" "$dir/root"
}
if ! find_sshd; then
  if command -v apt-get >/dev/null 2>&1 && command -v dpkg >/dev/null 2>&1; then
    (unpack_sshd) || echo "Orca could not download the package openssh-server." >&2
    rm -rf "$dir/download"
  fi
  if ! find_sshd; then
    echo "The container $ORCA_CONTAINER needs the program sshd. Please install OpenSSH's server in it." >&2
    exit 1
  fi
fi
libraries=
for folder in "$dir"/root/usr/lib/*-linux-*; do
  [ ! -d "$folder" ] || libraries="$folder"
done
keygen=$(command -v ssh-keygen || echo "$dir/root/usr/bin/ssh-keygen")
[ -e "$dir/host_key" ] || LD_LIBRARY_PATH=$libraries "$keygen" -q -t ed25519 -N '' -C '' -f "$dir/host_key" </dev/null >&2
touch "$dir/authorized_keys"
grep -qxF "$ORCA_PUBLIC_KEY" "$dir/authorized_keys" || printf '%s\n' "$ORCA_PUBLIC_KEY" >> "$dir/authorized_keys"

# An SSH login gets none of the container's variables by itself.
case ":$PATH:" in
  *":$HOME/.local/bin:"*) ;;
  *) PATH="$HOME/.local/bin:$PATH" ;;
esac
variables="\"ORCA_CONTAINER=$ORCA_CONTAINER\" \"ORCA_FOLDER=$ORCA_FOLDER\""
for name in $(env | sed -n 's/^\([A-Za-z_][A-Za-z0-9_]*\)=.*/\1/p'); do
  case "$name" in HOSTNAME|PWD|OLDPWD|SHLVL|TERM|_|LD_*|ORCA_*) continue ;; esac
  eval "value=\${$name-}"
  # Not every version of sshd can read these in its configuration.
  case "$value" in *[\"\\]*|*'
'*) continue ;; esac
  variables="$variables \"$name=$value\""
done
{
  echo "HostKey \"$dir/host_key\""
  echo "AuthorizedKeysFile \"$dir/authorized_keys\""
  echo 'PidFile none'
  echo 'StrictModes no'
  echo 'PasswordAuthentication no'
  echo 'KbdInteractiveAuthentication no'
  echo 'AllowTcpForwarding yes'
  echo 'AllowStreamLocalForwarding yes'
  echo 'X11Forwarding no'
  echo 'PrintMotd no'
  echo 'PrintLastLog no'
  echo 'MaxSessions 256'
  echo 'Subsystem sftp internal-sftp'
  printf 'SetEnv %s\n' "$variables"
  for part in session auth; do
    program="$dir/root/usr/lib/openssh/sshd-$part"
    if [ "$sshd" = "$dir/root/usr/sbin/sshd" ] && [ -x "$program" ]; then
      [ "$part" = session ] && option=SshdSessionPath || option=SshdAuthPath
      echo "$option $program"
    fi
  done
} > "$dir/sshd_config.new"
mv "$dir/sshd_config.new" "$dir/sshd_config"
{
  echo '#!/bin/sh'
  [ -z "$libraries" ] || printf 'LD_LIBRARY_PATH="%s" ' "$libraries"
  printf 'exec "%s" -i -f "%s"\n' "$sshd" "$dir/sshd_config"
} > "$dir/serve.new"
mv "$dir/serve.new" "$dir/serve"
echo "hostKey=$(cat "$dir/host_key.pub")"
echo "serve=$dir/serve"
`

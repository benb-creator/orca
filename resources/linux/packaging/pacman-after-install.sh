#!/bin/bash
# pacman runs this as root after an install and after an upgrade.
chmod 4755 /opt/Orca/chrome-sandbox || true
# Never replace a command of the same name that another package or the user put there.
if [ ! -e /usr/bin/orca-ide ] || [ -L /usr/bin/orca-ide ]; then
  ln -sfn /opt/Orca/resources/bin/orca-ide /usr/bin/orca-ide
fi
update-desktop-database -q /usr/share/applications 2>/dev/null || true

#!/bin/bash
if [ "$(readlink /usr/bin/orca-ide 2>/dev/null)" = /opt/Orca/resources/bin/orca-ide ]; then
  rm -f /usr/bin/orca-ide
fi
update-desktop-database -q /usr/share/applications 2>/dev/null || true

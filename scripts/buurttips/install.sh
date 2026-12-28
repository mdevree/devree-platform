#!/bin/bash
# Na back-up en tabelmigratie uitvoeren in de bronmap op de VPS.
set -euo pipefail
id dvbuurttips >/dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin dvbuurttips
mariadb <<'SQL'
CREATE USER IF NOT EXISTS 'dvbuurttips'@'localhost' IDENTIFIED VIA unix_socket;
GRANT INSERT, UPDATE, SELECT ON DeVreeMakelaardij_platform.buurt_tip TO 'dvbuurttips'@'localhost';
GRANT INSERT, UPDATE, SELECT ON DeVreeMakelaardij_platform.buurt_scan TO 'dvbuurttips'@'localhost';
GRANT INSERT, UPDATE, SELECT ON DeVreeMakelaardij_platform.buurt_verhaal TO 'dvbuurttips'@'localhost';
SQL
install -d -m755 /usr/local/lib/devree-buurttips
install -m644 gebied.py verzamel.py verhalen.py grenzen.json /usr/local/lib/devree-buurttips/
install -m644 devree-buurttips.{service,timer} /etc/systemd/system/
systemctl daemon-reload
systemd-analyze verify devree-buurttips.service devree-buurttips.timer

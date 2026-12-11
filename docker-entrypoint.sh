#!/bin/sh
# Starts Party Slop as an unprivileged user.
#
# Started as root (the default): makes the writable folders (/data, /music, /drawings, /emotes, yt-dlp) belong to
# PUID:PGID – so bind mounts created by the host (e.g. Unraid appdata, owned by nobody:users)
# just work – and then drops to that user. PUID/PGID default to 1000 ("node"); on Unraid use
# PUID=99 PGID=100.
# Started with --user …: runs as that user without touching any permissions.
set -e

if [ "$(id -u)" = "0" ]; then
  PUID="${PUID:-1000}"
  PGID="${PGID:-1000}"
  for dir in "${DATA_DIR:-/data}" "${MUSIC_DIR:-/music}" "${DRAWINGS_DIR:-/drawings}" "${EMOTES_DIR:-/emotes}" /opt/yt-dlp; do
    mkdir -p "$dir"
    # only touch what has the wrong owner (the music folder can be big)
    if ! find "$dir" \( ! -user "$PUID" -o ! -group "$PGID" \) -exec chown "$PUID:$PGID" {} + 2>/dev/null; then
      echo "[partyslop] Warnung: Konnte die Rechte von $dir nicht anpassen (z. B. NFS mit root_squash)." >&2
    fi
  done
  exec setpriv --reuid="$PUID" --regid="$PGID" --clear-groups --inh-caps=-all env HOME=/home/node "$@"
fi

exec "$@"

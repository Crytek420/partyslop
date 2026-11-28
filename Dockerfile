# syntax=docker/dockerfile:1
FROM node:22-slim

ENV NODE_ENV=production \
    PLAYER_PORT=8080 \
    HOST_PORT=8081 \
    DATA_DIR=/data \
    QUESTIONS_DIR=/questions \
    AVATARS_DIR=/avatars \
    EMOTES_DIR=/emotes \
    MUSIC_DIR=/music \
    SONGS_DIR=/songs \
    FIGURES_DIR=/figures \
    CONTENT_DIR=/content \
    YTDLP_COOKIES=/config/youtube-cookies.txt \
    YTDLP_PATH=/opt/yt-dlp/yt-dlp

RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*

# yt-dlp standalone binary for the build architecture (owned by "node" so "yt-dlp -U" works at runtime)
RUN mkdir -p /opt/yt-dlp && node -e "\
  const name = { x64: 'yt-dlp_linux', arm64: 'yt-dlp_linux_aarch64' }[process.arch]; \
  if (!name) { console.log('no yt-dlp build for ' + process.arch); process.exit(0); } \
  fetch('https://github.com/yt-dlp/yt-dlp/releases/latest/download/' + name).then(async (r) => { \
    if (!r.ok) throw new Error('download failed: ' + r.status); \
    require('fs').writeFileSync('/opt/yt-dlp/yt-dlp', Buffer.from(await r.arrayBuffer()), { mode: 0o755 }); \
  });" && chown -R node:node /opt/yt-dlp && (/opt/yt-dlp/yt-dlp --version || true)

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

COPY server ./server
COPY public ./public
COPY questions ./questions
COPY i18n ./i18n
COPY songs ./songs
COPY figures ./figures
COPY content ./content

COPY docker-entrypoint.sh /usr/local/bin/partypack-entrypoint
RUN mkdir -p /data /questions /avatars /emotes /figures /content /music /songs /config && chown -R node:node /data /music

# Starts as root only to fix the owner of /data and /music (bind mounts created by the host,
# e.g. Unraid appdata), then runs as PUID:PGID (default 1000 = "node"; Unraid: 99/100).
ENV PUID=1000 PGID=1000
ENTRYPOINT ["partypack-entrypoint"]

VOLUME ["/data", "/music"]
EXPOSE 8080 8081
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PLAYER_PORT+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/index.js"]

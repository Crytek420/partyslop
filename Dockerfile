# syntax=docker/dockerfile:1
FROM node:22-slim

ENV NODE_ENV=production \
    PLAYER_PORT=8080 \
    HOST_PORT=8081 \
    DATA_DIR=/data \
    QUESTIONS_DIR=/questions \
    AVATARS_DIR=/avatars \
    EMOTES_DIR=/emotes

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

COPY server ./server
COPY public ./public
COPY questions ./questions
COPY i18n ./i18n

RUN mkdir -p /data /questions /avatars /emotes && chown -R node:node /data
USER node

VOLUME ["/data"]
EXPOSE 8080 8081
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PLAYER_PORT+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/index.js"]

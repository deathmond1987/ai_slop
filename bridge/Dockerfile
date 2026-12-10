FROM node:26-alpine
WORKDIR /app

ENV NODE_ENV=production \
    BRIDGE_HOST=0.0.0.0 \
    BRIDGE_PORT=3001 \
    BRIDGE_DB_PATH=/app/data/bridge.sqlite

COPY package.json ./
COPY lib/ ./lib/
COPY server.mjs ./

RUN mkdir -p /app/data && chown -R node:node /app

USER node
EXPOSE 3001
VOLUME ["/app/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.BRIDGE_PORT||'3001')+'/healthz').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.mjs"]
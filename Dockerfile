FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=4321
COPY --chown=node:node .next/standalone/server.js .next/standalone/package.json ./
COPY --chown=node:node .next/standalone/.next ./.next
COPY --chown=node:node .next/standalone/node_modules ./node_modules
COPY --chown=node:node .next/static ./.next/static
COPY --chown=node:node public ./public
USER node
EXPOSE 4321
CMD ["node", "server.js"]

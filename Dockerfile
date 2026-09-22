FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html vite.config.js ./
COPY src ./src
COPY public ./public
COPY shared ./shared
COPY assets/branding/heatsafe-logo-concept-v2.png ./assets/branding/heatsafe-logo-concept-v2.png
RUN npm run build

FROM node:22-alpine AS runtime
ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/var/lib/heatsafe
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server.js ./
COPY lib ./lib
COPY shared ./shared
COPY routes ./routes
COPY validation ./validation
COPY scripts/backup.js ./scripts/backup.js
COPY scripts/mysql-setup.js ./scripts/mysql-setup.js
COPY scripts/mysql-archive-integration.js ./scripts/mysql-archive-integration.js
COPY database/mysql ./database/mysql
COPY scripts/postgres-setup.js ./scripts/postgres-setup.js
COPY scripts/postgres-import.js ./scripts/postgres-import.js
COPY scripts/postgres-archive-integration.js ./scripts/postgres-archive-integration.js
COPY database/postgres ./database/postgres
COPY data/heat-index-model.json ./data/heat-index-model.json
COPY --from=build /app/dist ./dist
RUN mkdir -p /var/lib/heatsafe && chown -R node:node /app /var/lib/heatsafe
USER node
EXPOSE 3000
VOLUME ["/var/lib/heatsafe"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]

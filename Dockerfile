# Une seule image : l'API sert aussi le front construit.
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci
COPY apps ./apps
RUN npm run build -w @fp/web

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production DATA_DIR=/data WEB_DIST=/app/web PORT=3002
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --omit=dev --workspace=@fp/api && npm cache clean --force
COPY apps/api/src apps/api/src
COPY --from=build /app/apps/web/dist /app/web
VOLUME /data
EXPOSE 3002
HEALTHCHECK CMD wget -qO- http://localhost:3002/health || exit 1
CMD ["node", "--disable-warning=ExperimentalWarning", "apps/api/src/index.ts"]

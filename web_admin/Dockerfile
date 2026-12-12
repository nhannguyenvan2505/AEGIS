# AEGIS web administration: the built single-page app behind a small static server.
# Build context: web_admin/. The image holds no secrets; the app calls /api/admin on the
# same address it was loaded from, so deploy/Caddyfile sends /api to the backend.
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM caddy:2.10-alpine
ARG AEGIS_CADDYFILE=Caddyfile
COPY ${AEGIS_CADDYFILE} /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv
EXPOSE 8080

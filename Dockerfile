# ---- Base image ----
FROM hmctsprod.azurecr.io/base/node:22-alpine AS base
USER root
RUN npm install -g corepack
RUN corepack enable
COPY --chown=hmcts:hmcts . .
USER hmcts

# ---- Build image ----
FROM base AS build
RUN yarn install
RUN yarn build

# ---- Runtime image ----
FROM base AS runtime
COPY --from=build /opt/app/dist ./dist
COPY --from=build /opt/app/libs ./libs

# No workspace name: the application is now the root workspace, so `focus` resolves to it and pulls
# the `libs/*` workspace dependencies with it.
RUN yarn workspaces focus --production
ENV NODE_ENV=production

WORKDIR /opt/app
EXPOSE 3000
CMD ["node", "dist/server.js"]

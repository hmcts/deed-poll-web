# ---- Base image ----
FROM hmctsprod.azurecr.io/base/node:24-alpine AS base
USER root
RUN npm install -g corepack@0.36.0
RUN corepack enable
COPY --chown=hmcts:hmcts . .
USER hmcts

# ---- Build image ----
FROM base AS build
# `--immutable` explicitly: Yarn 4 only infers it from `CI`, which `az acr build` does not set, so without
# it a lockfile that disagrees with the manifests is silently resolved and rewritten and the shipped image
# can hold versions the lockfile does not pin. This is why `.dockerignore` keeps `e2e-tests/package.json`
# in the context — dropping the whole workspace changes the resolution and fails with YN0028.
RUN yarn install --immutable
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

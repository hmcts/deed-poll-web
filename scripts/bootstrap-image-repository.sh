#!/bin/sh
set -eu

# withAcrClient logs in by subscription alias, not deployment environment (e.g. nonprod vs aat).
export AZURE_CONFIG_DIR="/opt/jenkins/.azure-${SUBSCRIPTION_NAME:?withAcrClient must establish the subscription login}"
registry="${TEAM_CONTAINER_REGISTRY:-${REGISTRY_NAME:?Registry name is required}}"

# A successful catalogue query distinguishes absence from authentication, permission or network errors.
repository_exists=$(az acr repository list \
  --name "$registry" \
  --subscription "${REGISTRY_SUBSCRIPTION:?Registry subscription is required}" \
  --query "contains(@, 'deed-poll/web')" \
  --output json)

case "$repository_exists" in
  true) ;;
  false)
    az acr import \
      --force \
      --name "$registry" \
      --resource-group "${REGISTRY_RESOURCE_GROUP:?Registry resource group is required}" \
      --subscription "$REGISTRY_SUBSCRIPTION" \
      --source hmctsprod.azurecr.io/base/node:22-alpine \
      --image deed-poll/web:bootstrap
    ;;
  *)
    echo "Unexpected response when checking the web image repository" >&2
    exit 1
    ;;
esac

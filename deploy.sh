#!/usr/bin/env bash
set -euo pipefail

# Lens Pro Vision — One-Command Google Cloud Run Deployment Script
# Usage:
#   ./deploy.sh [PROJECT_ID] [REGION] [SERVICE_NAME] [CUSTOM_SUBDOMAIN]
#
# Examples:
#   ./deploy.sh my-gcp-project us-west2 lens-camera
#   ./deploy.sh my-gcp-project us-west2 lens-camera phone-camera

PROJECT_ID="${1:-$(gcloud config get project --quiet 2>/dev/null || true)}"
REGION="${2:-us-west2}"
SERVICE_NAME="${3:-lens-camera}"
CUSTOM_SUBDOMAIN="${4:-}"

if [[ -z "${PROJECT_ID}" ]]; then
  echo "Error: No Google Cloud PROJECT_ID specified and no default project configured in gcloud." >&2
  echo "Usage: ./deploy.sh <PROJECT_ID> [REGION] [SERVICE_NAME] [CUSTOM_SUBDOMAIN]" >&2
  exit 1
fi

echo "==> Checking project tier for [${PROJECT_ID}]..."
IS_STARTER_TIER=$(gcloud resource-manager tags bindings list \
  --parent="//cloudresourcemanager.googleapis.com/projects/${PROJECT_ID}" \
  --effective \
  --filter="namespacedTagValue=google/system:managedBy/GCP-SaaS" \
  --format="value(namespacedTagValue)" \
  --quiet 2>/dev/null || true)

TIER_FLAGS=()
if [[ -n "${IS_STARTER_TIER}" ]]; then
  echo "==> Starter Tier project detected (applying --max=1 --no-cpu-boost)"
  TIER_FLAGS+=(--max=1 --no-cpu-boost)
fi

DOMAIN_FLAGS=()
if [[ -n "${CUSTOM_SUBDOMAIN}" ]]; then
  CLEAN_SUB="${CUSTOM_SUBDOMAIN%.cloud.run}"
  echo "==> Mapping free custom domain: https://${CLEAN_SUB}.cloud.run"
  DOMAIN_FLAGS+=("--domain=${CLEAN_SUB}.cloud.run")
fi

echo "==> Deploying [${SERVICE_NAME}] to Cloud Run in [${REGION}]..."
CLOUDSDK_CORE_INTERACTIVE_UX_STYLE=OFF gcloud alpha run deploy "${SERVICE_NAME}" \
  --project="${PROJECT_ID}" \
  --source . \
  --no-build \
  --base-image=nodejs22 \
  --run-upload \
  --region="${REGION}" \
  --allow-unauthenticated \
  "${TIER_FLAGS[@]}" \
  "${DOMAIN_FLAGS[@]}" \
  --labels=managed-by=antigravity \
  --quiet

SERVICE_URL=$(gcloud run services describe "${SERVICE_NAME}" \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --format="value(status.url)" \
  --quiet)

echo ""
echo "✔ Deployment complete!"
echo "  Default HTTPS URL: ${SERVICE_URL}"
if [[ -n "${CUSTOM_SUBDOMAIN}" ]]; then
  CLEAN_SUB="${CUSTOM_SUBDOMAIN%.cloud.run}"
  echo "  Custom HTTPS URL:  https://${CLEAN_SUB}.cloud.run (takes ~8-10s to propagate)"
fi

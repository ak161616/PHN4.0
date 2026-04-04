# Workspace

## Overview

pnpm workspace monorepo using TypeScript. Each package manages its own dependencies.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database**: PostgreSQL + Drizzle ORM
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)
- **AI Integrations**: Replit AI Integrations (OpenAI + Anthropic, no user API keys needed)

## Artifacts

### API Server (`artifacts/api-server`)
Express 5 backend serving:
- `GET /api/healthz` — health check
- `GET /v1/models` — OpenAI-compatible model list
- `POST /v1/chat/completions` — OpenAI-compatible proxy (streams supported)
  - `Authorization: Bearer ${PROXY_API_KEY}` required
  - `gpt-*` / `o*` models → Replit OpenAI Integration
  - `claude-*` models → Replit Anthropic Integration

### API Portal (`artifacts/api-portal`)
React + Vite frontend at `/` showing:
- Live health status indicator
- Base URL, endpoint URLs with copy buttons
- CherryStudio 4-step setup guide
- Model list with OpenAI/Anthropic color tags

## Environment Variables / Secrets

- `PROXY_API_KEY` — Bearer token to protect the `/v1` proxy endpoints
- `AI_INTEGRATIONS_OPENAI_BASE_URL` / `AI_INTEGRATIONS_OPENAI_API_KEY` — auto-set by Replit
- `AI_INTEGRATIONS_ANTHROPIC_BASE_URL` / `AI_INTEGRATIONS_ANTHROPIC_API_KEY` — auto-set by Replit
- `SESSION_SECRET` — session signing secret

## Key Commands

- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- `pnpm --filter @workspace/api-server run dev` — run API server locally

See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details.

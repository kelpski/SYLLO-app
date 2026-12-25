# Werloo — Your school week, in one place.

AI-powered personal school assistant for students (13–19), starting with Latvia.

This repository is the product monorepo (web app, mobile app, shared packages, Supabase).
The marketing website lives in the separate `SYLLO-website` repository.

- [ARCHITECTURE.md](ARCHITECTURE.md) — how the system fits together
- [DEVELOPMENT_PLAN.md](DEVELOPMENT_PLAN.md) — phased roadmap
- [docs/IMPLEMENTATION_STATUS.md](docs/IMPLEMENTATION_STATUS.md) — feature checklist

## Quick start

```bash
pnpm install
cp .env.example apps/web/.env.local   # fill in Supabase keys
pnpm typecheck && pnpm test
pnpm --filter @syllo/web dev
```

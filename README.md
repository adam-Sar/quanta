# DataLint

Data quality workbench built with FastAPI, PostgreSQL, Polars, React, and LangGraph + Gemini.

## Quick start

```bash
cp .env.example .env
docker compose up --build
```

For Gemini reasoning and chat, set `LLM_PROVIDER=gemini`, `LLM_API_KEY=...`, and `LLM_MODEL=gemini-3.5-flash-lite` in `.env`.

### Endpoints & local dev

- API docs: <http://localhost:8000/docs>
- Health / readiness: `/health`, `/health/ready`
- Backend tests: `cd backend && pytest -q`
- Frontend dev server: `cd frontend && npm install && npm run dev`

## Layout

```text
backend/
  app/         FastAPI routes, services, Polars analysis, LangGraph agent
  migrations/  Alembic revisions
  tests/       unit and API tests
frontend/
  src/         React + Vite UI
docker-compose.yml
.env.example
```

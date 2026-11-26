# Implementation decisions

- **Static-first.** Next.js 16.4.6 and React 19.3.1 produce a prebuilt static dashboard. An explicit local API URL adds an authenticated connection. Tailwind 4.3.5 and Lucide 1.81.0 support the interface. The graph uses inline SVG and an adjacent semantic table.
- **One event contract.** JSON Schema is generated from the named property rules. TypeScript types and JavaScript guards cover the local SDK. The Python collector enforces the generated JSON Schema. Fixture tests enforce agreement between runtimes.
- **PostgreSQL as the ledger.** PostgreSQL 17, FastAPI 0.165.0, SQLAlchemy 2.0.58 and Alembic 1.20.1 cover transaction boundaries and migration history. SQL funnel computation avoids fetching full event envelopes for large windows. Other reports use bounded reads. Data summaries derive from current source rows so deletion can stay atomic.
- **Deterministic evidence.** Story text comes from source counts and an exact query definition. Data is never handed to an external LLM. The static fixture is bundled and runs in-browser.

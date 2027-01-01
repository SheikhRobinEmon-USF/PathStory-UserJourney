.PHONY: setup dev local seed test py-test e2e check screenshots demo release

export NEXT_TELEMETRY_DISABLED = 1

setup:
	pnpm install --frozen-lockfile
	uv sync --locked

dev:
	pnpm dev

local:
	python3 scripts/local_env.py
	docker compose up --build -d --wait

seed:
	python3 scripts/generate_events.py
	python3 scripts/generate_contract.py
	python3 scripts/generate_activation_cases.py
	python3 scripts/generate_release_cases.py

test:
	pnpm test
	uv run --locked pytest

py-test:
	uv run --locked pytest

e2e:
	pnpm build
	pnpm e2e

check:
	pnpm lint
	pnpm typecheck
	uv run --locked ruff check services scripts tests/integration
	$(MAKE) test
	pnpm build

screenshots:
	pnpm build
	PATHSTORY_SCREENSHOTS=1 pnpm e2e

demo:
	pnpm build
	python3 -m http.server 3100 --bind 127.0.0.1 --directory apps/web/out

release: check
	pnpm e2e
	pnpm audit --prod
	pnpm --filter @pathstory/dashboard licenses list --prod

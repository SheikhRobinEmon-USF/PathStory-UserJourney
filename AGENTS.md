# PathStory contributor instructions

Read [MASTER_PLAN.md](MASTER_PLAN.md), [PROJECT_STATUS.md](PROJECT_STATUS.md), [ARCHITECTURE.md](ARCHITECTURE.md), and the relevant section of the [specification](docs/PATHSTORY_SPEC.md). Maintain existing decisions and use small, testable changes.

Run `make check` and the appropriate Playwright and PostgreSQL checks. Document measured results and remaining limits. Use generated fictional data and keep real visitor tracking disabled on the static demo. Preserve tenant and role isolation and derive all stories from verified facts.

This repository has one contributor, Sheikh Robin Emon. Preserve his configured Git identity for authorized commits and omit co-author trailers.

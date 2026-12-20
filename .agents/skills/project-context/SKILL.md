---
name: project-context
description: Trace product ownership and consumers before a cross-package design decision.
---

# Project context

Read README.md and docs/architecture/packages-audit.md. Check .tasks/ and the current imports with `git grep -n '@pokedex/core' -- packages mobile`. Trace one user journey from client through gateway to fixtures or service. Confirm ownership against exports and tests.

Record the goal, current consumers, compatibility impact and rollback. Mark proposed consumers separately. Prefer a shared core rule only when both clients need it and it has no platform dependencies. Summarize open decisions with the evidence needed to resolve them.

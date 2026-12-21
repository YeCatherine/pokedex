# Pokédex engineering guide

Read the [README](README.md), [package audit](docs/architecture/packages-audit.md) and relevant tests before editing. Use the current manifests for commands. Check Git status and any local notes in .tasks/ first. Preserve other contributors' changes.

## Boundaries

- The web app is packages/pokedex (@monorepo/pokemon-app); the template examples were removed. Keep platform-free rules and typed queries in packages/pokedex-core. Web, Expo and Compare consume them. Keep storage and UI in each client.
- packages/pokedex-api owns the GraphQL schema and upstream behavior. Generate the shared client from the web workspace. Never hand-edit generated gql files.
- services/search is the Python reference for retrieval. Check parity in services/search-rs. services/drops-rs owns location and catch rules. The Tauri shell lives under desktop/.
- Default to offline fixtures. Keep live requests, local model downloads and deployment explicit. Keep credentials, local paths and machine state out of commits.

## Workflow

Use Node from .nvmrc, enable pnpm with Corepack and run `pnpm install --frozen-lockfile` at the root. See [migration and rollback](docs/pnpm.md) for workspace boundaries. Run `pnpm check:scripts` after command or tooling changes. Use `pnpm dev` (or `pnpm dev:offline`) to run every service and the app; `pnpm start` serves the production build.

Pick the relevant playbook below. They work without global plugins. If Jellybot is installed, use its project-context and impact review workflows for consequential decisions. Check existing ownership and consumers before adding abstractions. Distinguish observed behavior from plans. Ask only when missing intent affects the design.

| Role                     | Playbook                                                                                                                 |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| Architect                | [Project context](.agents/skills/project-context/SKILL.md) and [workspace](.agents/skills/monorepo-development/SKILL.md) |
| Frontend engineer        | [React and Forma](.agents/skills/frontend-development/SKILL.md)                                                          |
| Mobile engineer          | [Expo](.agents/skills/mobile-development/SKILL.md)                                                                       |
| Backend engineer         | [Gateway](.agents/skills/backend-development/SKILL.md)                                                                   |
| AI engineer              | [Retrieval](.agents/skills/ai-search/SKILL.md) and [Rust](.agents/skills/rust-development/SKILL.md)                      |
| QA engineer and reviewer | [Quality gates](.agents/skills/quality-gates/SKILL.md)                                                                   |

Use the matching profiles in .codex/agents or .claude/agents when delegation is requested. They set each role's tools or sandbox and point at the playbooks; .agents/skills holds the only copy of each playbook. Cursor and other tools that read AGENTS.md need no rule file of their own. Give each worker a bounded scope. Review the combined diff and rerun integration checks.

## Completion

Add a regression case for changed behavior. Follow the quality-gates playbook. Preserve assertions and report failed or unavailable checks. Review generated files, lockfile changes and screenshots before committing. Keep machine state under ignored .jellybot/; task notes in .tasks/ stay local and untracked. Report changes, checks, evidence and residual risks. Never publish or deploy without authorization.

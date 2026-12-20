---
name: mobile-development
description: Work on Expo routes, native UI and shared core consumption.
---

# Mobile development

Read mobile/metro.config.js and the affected screens in mobile/app. Keep native adapters separate from shared collection and query logic. Verify Metro resolves the linked core without bundling another React instance.

In mobile run `npm ci`, `npm run typecheck`, `npm run lint` and `npm test`. For UI changes follow README.md and the flows in mobile/maestro. Confirm the fixture API is reachable from the selected simulator. Name the tested platform and distinguish native checks from mobile browser coverage.

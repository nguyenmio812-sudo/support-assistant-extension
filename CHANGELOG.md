# Changelog

## 0.18.0

- Add a provider selector so each user can choose OpenAI or Claude without changing issue/follow-up data.
- Add curated model choices with `gpt-6.1-terra` and `claude-sonnet-5-5` as recommended defaults.
- Automatically replace retired or unknown stored models with the current provider default.
- Add OpenAI Responses API and Claude Messages API clients with structured JSON output.
- Add provider-specific key validation, explicit transmission confirmation and provider tests.
- Scope `npm test` to extension tests so unrelated workspace projects cannot break this package.

## 0.17.0

- Separate customer check-ins and Crisp/Jira issue tracking into independent tabs, forms, cards and counters.
- Scope duplicate detection to each record kind so the same Crisp conversation can be tracked independently in both tabs.
- Restore issue groups and keep Jira status, sync and reported-to-customer controls exclusively in Crisp Issue.
- Keep notes, scheduled notifications and check-in completion in Follow up khách, including completion without a scheduled reminder.
- Migrate existing reminders into customer records without dropping issue data or schedules; preserve Reload-only upgrades.

## 0.16.0

- Add persistent Crisp follow-up notes, schedules, snooze, completion and cancellation without requiring Jira or AI.
- Add overdue/today/upcoming groups, optional desktop notifications and an overdue toolbar badge.
- Rebuild reminder alarms after worker startup/reload and catch up missed deadlines.
- Centralize issue mutations in the service worker and merge only changed fields to prevent stale Jira snapshots overwriting user edits.
- Migrate legacy issues once, preserve intentionally empty local lists, dedupe Crisp links and preserve URL fragments.
- Preserve installed extension data through Reload; no uninstall/reinstall required.
- Add behavior tests and a synthetic browser preview harness.

## 0.15.0

- Redesign the side panel as a responsive operational workspace without changing storage or API contracts.
- Add shared color, spacing, typography, radius, focus, and motion tokens.
- Reorganize summary, reply drafting, Jira search, manual issue entry, and issue tracking around clearer action hierarchy.
- Add responsive behavior for narrow and wide side panels.
- Redesign Settings into separate security, OpenAI, and Jira sections with local secret visibility controls.
- Add inline status regions, keyboard-accessible tabs, stronger focus states, and reduced-motion support.
- Add UI contract tests that protect DOM IDs, storage keys, issue fields, responsiveness, and baseline accessibility.

## 0.14.0

- Replace direct Claude integration with OpenAI Responses API.
- Add strict structured output validation and basic PII/token redaction.
- Move credentials from Chrome Sync to local storage and remove the legacy Claude key.
- Restrict default host access to OpenAI; request Jira tenant access at configuration time.
- Restrict conversation extraction to HTTPS `crisp.chat` pages and remove full-body fallback.
- Remove dynamic untrusted `innerHTML` rendering paths.
- Validate Crisp/Jira URLs and bind Jira links to the configured tenant.
- Preserve synchronization for completed Jira issues so reopened issues are detected.
- Add timeouts, retry/backoff, bounded Jira concurrency, tests, CI, and security/privacy documentation.

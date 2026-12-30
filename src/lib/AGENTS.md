- Recovery backups are separate from device sync: encrypt on-device with a 160-bit recovery code, use token-checked RPCs, optimistic revisions and daily snapshots to prevent stale sync from destroying every copy. Never upload AI keys, demo or empty budgets.
- Balance availability is live card+cash minus all setAside; never multiply a carried one-day norm across an interval or subtract today's spending again.
- Telegram delivery is browser-only in telegram.ts: direct form-encoded requests to api.telegram.org (avoiding preflights) or JSON POST to an optional on-device Yandex Cloud relay URL; errors carry safe codes, never raw URLs. Own-bot credentials and relay URL live only in report-delivery.ts storage, outside State, to exclude them from exports and sync. Claim the local day before sending; retry formatting only after a definite Telegram refusal.
- Report forecasts use recorded full calendar days, ordinary expenses plus planned payments once, without new income or savings; show net balance change separately from expense rate.

- Preserve trailing slashes in the router to avoid static-host redirect loops. Listed public routes are pre-rendered for static hosting; personal data loads only after hydration so generated HTML never contains a private budget.

- Screenshot parsing keeps recoverable complete rows and flags partial answers in the UI; never infer an amount from a damaged numeric prefix, because money must remain verifiable.

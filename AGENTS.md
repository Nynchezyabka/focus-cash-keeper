<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.
<!-- LOVABLE:END -->

- App is local-first: each person's budget lives only in localStorage via src/lib/budget.ts, no login — user requirement for privacy and instant start.
- Family sharing (src/lib/family.ts + family-api.ts) sends only a whitelisted snapshot (`snapshotOf`, optional `sharedTxs`) via SECURITY DEFINER Postgres RPCs called with the publishable key; code/token are checked inside the RPCs, tables have RLS with no policies; keep supabase/family-setup.sql in sync with migrations — no app server is needed, so it runs on static hosting (Layero) and the app must keep working without the cloud.
- Foreign-currency spending is stored in rubles with `Tx.orig`; rates from cbr-xml-daily.ru cached in localStorage (src/lib/fx.ts) — works offline and without VPN.
- Family numbers are always recomputed by `familyTotals` from members' snapshots, never stored — they must stay correct as dates move.
- AI expense parsing runs in the browser with the user’s own key (BYOK) and falls back to a local parser — no server is involved in AI.
- Money is split into card (`balance`) and `cash`; every tx carries `method`, and `calc` uses their sum — keeps card/cash consistent everywhere.
- Category colors resolve centrally in budget.ts from local groupAppearance and optional palette IDs; group shade mode overrides individual colors without deleting them, so toggling it off restores personal choices. Shade mixing uses global CSS tokens.
- BYOK endpoints resolve centrally in parse.ts from detected key, optional per-purpose base URL override and model; legacy saved connections are ignored — keeps AI settings simple while surviving provider address changes.
- Credit schedules live on parent obligations with stable row IDs; virtual one-off obligations feed existing payment/forecast logic, and outstanding totals derive only from linked expense transactions so undo never requires a stored debt balance.
- Advisor date-change cards resolve IDs against fresh local state before applying; paid schedule rows are immutable and unsupported scenarios must not be calculated by the model.
- Advisor facts have a readable presentation mode separate from the AI prompt; hide internal IDs only in the UI so action references remain intact.
- Debt fee terms live on one-off obligations; debt-fee.ts derives non-compounding calendar-day fees from explicit tiers, daily caps, grace days and linked principal repayments without changing wallet or reserved amounts, so undo and offline use stay deterministic.
- One `CategoryPicker` (src/components/Pickers.tsx) is used on every screen that chooses a category — the same chooser everywhere.
- Offline/updates: hand-written `public/sw.js` (pages network-first with 2.5s timeout, hashed /assets cache-first, cache named by `?v=APP_VERSION`) registered by `src/lib/pwa.ts`, which auto-checks on launch/focus and reloads once; disabled in editor previews — new versions arrive automatically and old ones never resurface, still offline.
- AI economy mode: local keyword parse first, AI only for unknown words; saved items teach keywords via `learnKeys` — saves the user's AI requests.
- App version lives in APP_VERSION (src/lib/pwa.ts); bump it and prepend a CHANGELOG entry (src/lib/whatsnew.ts) with every user-visible change — drives the «Что нового» popup after updates.
- Savings goals (src/lib/goals.ts) are labels on part of `cushion`: a goal's money is derived from txs tagged `goal` (kind "goal" = move inside savings), never stored — undo and export work as for any tx.
- Family goals sync via the separate RPC `family_goals_push` (supabase/family-goals.sql) and only my own contribution leaves the phone; a missing RPC on an old database is ignored.
- Anonymous RPCs always validate input size; tables are REVOKEd from anon/authenticated and helper functions are not executable from outside — the publishable key is public.
- Feedback owner key is set only in SQL Editor (`feedback_set_owner`); checks go through `_fb_check`, which never raises so the failure counter survives (5 fails → 15 min lock).
- Fonts are bundled via @fontsource and a CSP meta tag is emitted in production builds only (dev needs Vite websockets) — no third-party origins besides DB, CBR, Telegram Bot API and the AI provider.
- Family/feedback DB endpoint resolves via src/lib/server.ts (`activeServer`: per-device own server in localStorage, else build-time env) — lets users detach from the author's backend without rebuilding.
- Own-device sync (src/lib/device-sync.ts, vault-crypto.ts, supabase/device-sync.sql): computer shows a pairing code/QR, phone answers; budget is AES-GCM encrypted on device, the DB stores only ciphertext via token-checked RPCs, last write wins, AI keys never leave a device — keeps privacy without accounts.
- Keep the original auditor passport as a dated snapshot below a current correction summary in docs/passport.md — preserves audit provenance without presenting resolved issues as current defects.
- Exclude managed generated integration files from project ESLint checks — regeneration must not require hand-editing platform-owned code.
- Shell owns the shared back control for secondary pages, including Family; primary navigation and Plan tabs omit it to keep navigation consistent.
- Budget is mirrored to IndexedDB (src/lib/shadow-store.ts) and restored at launch by storage-guard.ts only when the live budget is empty, before device sync starts — survives localStorage wipes offline.

- Final payment settlement is a marker on its linked expense transaction, not a changed plan amount; remainingPayment and schedule totals respect it so undo/export stay deterministic.
- Extra income uses incomeId/exact legacy names; reserve unpaid 60-day payments first and cap/rebase carry at two norms, so gifts and changed plans cannot inflate today.
- Chat multi-selection copies clean visible messages in chronological order and deletes only selected indices while sending is disabled, preserving saved chat sync.
- Use explicit income skips and latest-occurrence reminders; shared calendar edits preserve skips to prevent reactivation.

- Savings uses one withdrawal form for overview and goal actions to keep transactions consistent.

- Pre-render the listed public routes for static hosting; personal budget data loads only after hydration, so the generated HTML contains no private budget.

# Architecture decisions

- Resolve customer/staff login by current phone/WhatsApp and linked account, offering several matching registrations as a choice instead of a block; never provision customer roles for staff. Reconcile edits with Auth/profile rollback; check deletion errors and remaining depots.

- Generate WhatsApp receipt PDFs in the browser from frozen thermal receipt markup and shared print styles; keep documents local and use native file sharing or explicit download plus a WhatsApp conversation, because click-to-chat cannot attach files or select a recipient for Web Share.

- Gate customer account navigation and new posted fiado sales by an explicit per-customer depot authorization; keep historical debts and repayments intact when authorization is revoked.
- Share one depot-scoped customer permission query between the portal home and menu, enable it only after depot selection, refresh on reconnect/focus with a polling recovery, and propagate lookup errors rather than caching them as denied permission.

- Apply customer self-edits through an authenticated, allowlisted database RPC that resolves the same identity from pre-edit data, synchronizes personal fields across its registered depots and notifies each depot in one transaction; preserve depot-specific credit, permissions and history, and keep direct writes staff-only.

- Derive delivery availability per depot through a narrow boolean database RPC combining its cash session and delivery setting, and enforce it on app-order inserts so stale screens cannot submit unavailable deliveries.

- Apply recent-cash corrections (edit and delete of posted movements) only through single-use supervisor password authorizations and one database transaction, preserving audit history and reversing inventory/credit deltas; never mutate posted sale movements independently. The "Voltar" button on the post-finalize receipt is the exception decided by the user: it reopens the sale directly via `venda_reabrir_direto` with no supervisor authorization, still reversing stock/cash/fiado in one transaction and logging the audit.

- Apply the restaurant visual system through semantic tokens and shared UI primitives.
- Resolve delivery fees with a shared distance-band evaluator for summary, address confirmation and submission; key evaluations by depot settings and address to prevent stale legacy fees.
- Initialize depot job titles with a database insert trigger so every creation path gets the same defaults without depending on another depot remaining present.
- Enforce depot isolation in the database: RLS scopes rows to the user's active depot, uniqueness and sale numbering are per depot, and triggers reject links to rows from another depot — so no client code path can mix depots.
- Print all thermal documents with shared scoped receipt styles and identity builders; render receipts frozen and reports as wrapping HTML, and print via a hidden same-tab iframe started only after the new-sale screen has painted, because the print dialog freezes the page and Edge silent printing may never fire afterprint.
- Audit every operational table through the generic `tg_auditoria` trigger and privileged server actions through the `registrar_auditoria` RPC; the trigger skips updates that only change control fields (`updated_at`, `deposito_ativo_id`) so automatic profile writes never flood the audit log.
- Derive a client's depot list from the client records matching their profile CPF plus the phone numbers of those records, and persist the links before listing, so a person registered in several depots always sees every one of them (and the distances) without re-registering.
- Change the user's own password through the browser Supabase client (`auth.updateUser`) and let the server function only validate strength, clear `must_change_password` and audit; admin-API password updates revoke the session and throw the user back to the login screen.
- Drive the customer app's order-entry buttons from the per-depot `tags` table (seeded by an insert trigger with the two default temperature tags): each enabled tag renders as a button and its `modo_preco` ("deposito" or "loja") decides which product price is charged, so new buttons never require code changes.
- Link products to tags through the `produto_tags` join table (many-to-many, depot-checked, ON DELETE CASCADE); the legacy `produtos.tag_id` column is deprecated read-only. Derive all catalog levels from the linked tags through the shared product filter so categories and subcategories cannot expose unrelated products.
- Decide the customer app's catalog landing screen with the shared `decisaoDeAberturaDaTag` helper: a tag whose visible products sit in a single category skips the category buttons and opens its subcategories or products directly, and "Voltar" then returns to the tag list.

- Realtime uses unique channels for existing published operational tables. Shared hooks invalidate on events/rejoins, recover on foreground/online return, and poll only while disconnected. Mount useRealtimeSync once in the authenticated layout; use useRealtimeRefresh publicly. Publish added operational tables in their migration; exclude GPS/private tables.
- Send alerts via `/push-sw.js`; resolve missing customer links from current identifiers after delivery RLS, then verify customer role and depot membership so legacy customers receive push safely.
- Keep active GPS behind RLS, courier RPCs and expiring tokens; Realtime sends data-free doorbells. GPS is foreground-only. Open tracking in the same tab; never loop blocked maps to their alias. Load Maps only on safe authorized origins, with origin-only referrers and retry.
- Recheck push authorization on customer entry, navigation and foreground return; only hide activation after successful subscription persistence, and request browser permission only from a user gesture.
- Couriers use /portal and /portal/entregas, never staff screens; alerts link there. Share the profile query so menu/home agree on identity. Separate read-only completed history from active actions; scope both to authenticated courier IDs and selected depot under RLS.

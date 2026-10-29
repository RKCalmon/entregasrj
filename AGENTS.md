# Architecture decisions

- Resolve customer/staff login by current phone/WhatsApp and linked account; never provision customer roles for staff. Reconcile edits with Auth/profile rollback; check deletion errors and remaining depots.

- Generate WhatsApp receipt PDFs in the browser from frozen thermal receipt markup and shared print styles; keep documents local and use native file sharing or explicit download plus a WhatsApp conversation, because click-to-chat cannot attach files or select a recipient for Web Share.

- Gate customer account navigation and new posted fiado sales by an explicit per-customer depot authorization; keep historical debts and repayments intact when authorization is revoked.
- Share one depot-scoped customer permission query between the portal home and menu, enable it only after depot selection, refresh on reconnect/focus with a polling recovery, and propagate lookup errors rather than caching them as denied permission.

- Apply customer self-edits through an authenticated, allowlisted database RPC that resolves the same identity from pre-edit data, synchronizes personal fields across its registered depots and notifies each depot in one transaction; preserve depot-specific credit, permissions and history, and keep direct writes staff-only.

- Derive delivery availability per depot through a narrow boolean database RPC combining its cash session and delivery setting, and enforce it on app-order inserts so stale screens cannot submit unavailable deliveries.

- Apply recent-cash corrections (edit and delete of posted movements) only through single-use supervisor password authorizations and one database transaction, preserving audit history and reversing inventory/credit deltas; never mutate posted sale movements independently. The "Voltar" button on the post-finalize receipt is the exception decided by the user: it reopens the sale directly via `venda_reabrir_direto` with no supervisor authorization, still reversing stock/cash/fiado in one transaction and logging the audit.

- Apply the restaurant operations visual system through semantic global tokens and shared UI primitives so all current and future screens stay consistent.
- Initialize depot job titles with a database insert trigger so every creation path gets the same defaults without depending on another depot remaining present.
- Enforce depot isolation in the database: RLS scopes rows to the user's active depot, uniqueness and sale numbering are per depot, and triggers reject links to rows from another depot — so no client code path can mix depots.
- Print thermal documents through a hidden same-tab iframe, unmount the receipt dialog instantly (no exit animation) and start printing only after the new-sale screen has painted, because the browser print dialog freezes the page and Edge silent printing may never fire afterprint.
- Print all thermal documents with shared scoped receipt styles and shared identity builders; freeze rendered sale receipts and render reports as wrapping HTML rather than padded monospace text, so every document preserves its data within the same physical paper width.
- Audit every operational table through the generic `tg_auditoria` trigger and privileged server actions through the `registrar_auditoria` RPC; the trigger skips updates that only change control fields (`updated_at`, `deposito_ativo_id`) so automatic profile writes never flood the audit log.
- Resolve a login identifier to a choice instead of a block: when one phone number matches several registrations the caller returns the candidates and the UI asks which one is the user, because blocking here locks people out of their own accounts.
- Derive a client's depot list from the client records matching their profile CPF plus the phone numbers of those records, and persist the links before listing, so a person registered in several depots always sees every one of them (and the distances) without re-registering.
- Change the user's own password through the browser Supabase client (`auth.updateUser`) and let the server function only validate strength, clear `must_change_password` and audit; admin-API password updates revoke the session and throw the user back to the login screen.
- Drive the customer app's order-entry buttons from the per-depot `tags` table (seeded by an insert trigger with the two default temperature tags): each enabled tag renders as a button and its `modo_preco` ("deposito" or "loja") decides which product price is charged, so new buttons never require code changes.
- Link products to tags through the `produto_tags` join table (many-to-many, depot-checked, ON DELETE CASCADE); the legacy `produtos.tag_id` column is deprecated read-only. Derive all catalog levels from the linked tags through the shared product filter so categories and subcategories cannot expose unrelated products.
- Decide the customer app's catalog landing screen with the shared `decisaoDeAberturaDaTag` helper: a tag whose visible products sit in a single category skips the category buttons and opens its subcategories or products directly, and "Voltar" then returns to the tag list.

- Realtime uses unique channels for existing published operational tables. Shared hooks invalidate on events/rejoins, recover on foreground/online return, and poll only while disconnected. Mount useRealtimeSync once in the authenticated layout; use useRealtimeRefresh publicly. Publish added operational tables in their migration; exclude GPS/private tables.
- Send alerts via `/push-sw.js`; resolve missing customer links from current identifiers after delivery RLS, then verify customer role and depot membership so legacy customers receive push safely.
- Store only the latest active-delivery GPS behind RLS; assigned couriers use authenticated RPCs, public reads require expiring opaque tokens, and Realtime sends data-free doorbells. GPS is foreground-only with a stale cutoff and best-effort wake lock.
- Recheck push authorization on customer entry, navigation and foreground return; only hide activation after successful subscription persistence, and request browser permission only from a user gesture.

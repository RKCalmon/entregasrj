# Architecture decisions

- Resolve customer/staff login by current phone/WhatsApp and linked account, offering several matching registrations as a choice instead of a block; never provision customer roles for staff. Reconcile edits with Auth/profile rollback; check deletion errors and remaining depots.

- Generate WhatsApp receipt PDFs in the browser from frozen thermal receipt markup and shared print styles; keep documents local and use native file sharing or explicit download plus a WhatsApp conversation, because click-to-chat cannot attach files or select a recipient for Web Share.

- Gate customer account navigation and new posted fiado sales by an explicit per-customer depot authorization; keep historical debts and repayments intact when authorization is revoked.
- Share one depot-scoped customer permission query between the portal home and menu, enable it only after depot selection, refresh on reconnect/focus with a polling recovery, and propagate lookup errors rather than caching them as denied permission.

- Apply customer self-edits through an authenticated, allowlisted database RPC that resolves the same identity from pre-edit data, synchronizes personal fields across its registered depots and notifies each depot in one transaction; preserve depot-specific credit, permissions and history, and keep direct writes staff-only.

- Derive delivery availability per depot through a narrow boolean database RPC combining its cash session and delivery setting, and enforce it on app-order inserts so stale screens cannot submit unavailable deliveries.

- Correct posted cash movements through single-use supervisor authorization and an audited transaction reversing inventory/credit; never mutate sale movements independently. Receipt "Voltar" is the exception: `venda_reabrir_direto` reopens without authorization, preserving transactional reversals and audit.

- Apply the restaurant visual system through semantic tokens and shared UI primitives.
- Share distance-band fees across portal and new staff deliveries, keyed by depot settings and delivery address; preserve posted-sale fees.
- Seed depot job titles with an insert trigger for defaults independent of other depots.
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
- GPS uses RLS, courier RPCs, expiring tokens and data-free Realtime. GPS is foreground-only. Customer tracking stays in-tab; staff tracking preserves the authenticated origin and allowlisted return to deliveries. Never transfer credentials or loop blocked map aliases; load Maps on safe origins with origin-only referrers and retry.
- Recheck push on entry/navigation/foreground; hide activation only after persistence, request permission by gesture, use ready registration and renew local subscriptions on owner conflicts without weakening RLS.
- Couriers use /portal and /portal/entregas, never staff screens; alerts link there. Share the profile query so menu/home agree on identity. Separate read-only completed history from active actions; scope both to authenticated courier IDs and selected depot under RLS.
- Customer history includes open sales with items/deliveries; compute totals without writes, scope depot/customer reads and surface errors.
- Courier navigation uses Maps/Waze universal links from addresses after starting; no new geocoding, GPS foreground-only.
- Courier acceptance: assigning `entregas.entregador_id` resets `aceite` to pendente via trigger; the courier answers only through `entregador_responder_entrega` (refusal unassigns), and staff acknowledge via `aceite_visto`. Online status uses Realtime Presence per depot room, keyed by funcionario id, never DB heartbeats (avoids audit floods).

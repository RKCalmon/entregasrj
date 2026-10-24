# Architecture decisions

- Apply the restaurant operations visual system through semantic global tokens and shared UI primitives so all current and future screens stay consistent.
- Initialize depot job titles with a database insert trigger so every creation path gets the same defaults without depending on another depot remaining present.
- Enforce depot isolation in the database: RLS scopes rows to the user's active depot, uniqueness and sale numbering are per depot, and triggers reject links to rows from another depot — so no client code path can mix depots.
- Print thermal documents through a hidden same-tab iframe and commit the new-sale state before printing, because Edge silent printing can leave popup receipts open without an afterprint event.

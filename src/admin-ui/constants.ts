/**
 * `actorId`/`reviewerId`/`createdBy`/etc. for every admin-ui-driven action. A per-operator value
 * is the seed of real user accounts, which PLAN.md §27 defers — not invented here. UI-driven
 * audit rows are therefore distinguishable from JSON-API-driven ones by this constant, but not
 * from each other.
 */
export const ADMIN_UI_ACTOR = 'admin-ui';

export const SESSION_COOKIE_NAME = 'admin.sid';

/** Hard limit on one login. Activity never extends it, so a stolen cookie always stops working. */
export const ADMIN_SESSION_MAX_MS = 8 * 60 * 60 * 1000;

/** A session with no requests for this long expires, even within `ADMIN_SESSION_MAX_MS`. */
export const ADMIN_SESSION_IDLE_MS = 60 * 60 * 1000;

# Moderation runbook

There is no admin dashboard in this version (build prompt §11). Moderators use these scripts against the production database. Run them from a machine with `DATABASE_URL` set to a role that can read and update `reports` and `users`.

## Reports

Every report is stored in the `reports` table and emailed to `SUPPORT_INBOX_EMAIL` when that is set.

```bash
pnpm --filter @plaaka/api reports:review
```

The command above lists open reports.

```bash
pnpm --filter @plaaka/api reports:review -- --id <report-id>
```

The command above shows one report in full, with the messages the reporter submitted.

```bash
pnpm --filter @plaaka/api reports:review -- --resolve <report-id> --note "Banned: asked buyers to meet in the parking lot"
```

The command above marks a report as reviewed and records what was done. The action is audit-logged.

```bash
pnpm --filter @plaaka/api reports:review -- --all
```

The command above lists every report, including reviewed ones.

**About submitted messages:**
- Chats are end-to-end encrypted, so the text in a report comes from the reporter's phone.
- The server confirms that each submitted message exists in the reporter's chat with the reported person, and who sent it.
- The server cannot confirm the text. Weigh it with that in mind, and look for patterns across reports.

## Banning

```bash
pnpm --filter @plaaka/api user:ban -- --username <name> --reason "<why>"
```

A ban takes effect immediately:
- All of the user's sessions are revoked.
- They can't sign in.
- Their cards disappear from every in-show search.
- They can't send messages.
- The ban is audit-logged.

```bash
pnpm --filter @plaaka/api user:ban -- --username <name> --unban
```

The command above lifts a ban.

## Automated anti-scraper blocks

Honeypot and canary hits ban the account automatically and block the IP and device for 24 hours. Bulk-scraping patterns throttle for 1 hour.

```bash
pnpm --filter @plaaka/api abuse
```

The command above shows active blocks and the last 7 days of flags.

```bash
pnpm --filter @plaaka/api abuse -- --unblock ip:203.0.113.9
```

The command above lifts a block. A false positive is most likely a shared venue IP.

```bash
pnpm --filter @plaaka/api user:ban -- --username <name> --unban
```

The command above reverses an automatic ban. Do this only after review: real apps never call the decoys.

## Guidance

- **Unsafe meetups:** requests to meet outside the venue or in parking lots are a ban-level offence on a second report, or on the first if combined with payment pressure.
- **Counterfeits:** ask the reporter for photos through support email before banning. The listing photos are available through the owner's account while the show is on.
- **Retention:** reports keep the reporter and target links until those accounts are deleted, after which the links are set to null. Delete resolved reports after 2 years.

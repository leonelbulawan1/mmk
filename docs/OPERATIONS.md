# Operations: schedule, migrations, backups, errors

## Scheduled work (`.github/workflows/scheduled-work`, file `keepalive.yml`)
Render's free server sleeps when idle, and time-based work only runs while it is awake: activating an
executor report after its waiting period, emailing a letter on its opening date, retrying failed emails.
A GitHub Actions job calls `GET /api/health` every 10 minutes, which wakes the server and runs that work.
The URL is public; set the repository variable `MMK_API_URL` to change it. GitHub may start a scheduled
job a few minutes late.

## Database migrations (Alembic, `backend/app/migrations`)
The server migrates its own database on start-up (`app/db.py: init_db`):
- an empty database is built by the migrations;
- a database from before migrations (tables but no `alembic_version`) is brought to the baseline the old
  way, marked as `0001_baseline`, then migrated.

| Revision | What |
|---|---|
| `0001_baseline` | the schema as of December 2026 |
| `0002_login_attempts` | wrong sign-in attempts stored in the database |
| `0003_date_checks` | PostgreSQL CHECKs: dates `YYYY-MM-DD`, times ISO 8601 |

Dates stay text on purpose: entries' and revisions' `created_at` are part of the vault's hash chain, so a
TIMESTAMPTZ column would change how they read back and break every stored hash. The CHECKs give the
validation without changing any stored value.

To change the schema: edit `app/models.py`, then in `backend/`:
```
alembic revision --autogenerate -m "what changed"   # review the file it writes
alembic upgrade head                                 # or just restart the server
```
`tests/test_migrations.py` fails if the models change without a migration.

## Backups (`.github/workflows/backup.yml`)
Nightly at 02:17 Manila: `pg_dump` → encrypted with a passphrase (AES-256) → restored into a throwaway
PostgreSQL → every vault's hash chain verified (`scripts/verify_backup.py`) → the encrypted file kept as
a workflow artifact for 30 days.

Set two repository secrets (GitHub → Settings → Secrets and variables → Actions):
- `BACKUP_DATABASE_URL` – the Neon connection string
- `BACKUP_PASSPHRASE` – a long passphrase. Keep a copy somewhere safe: without it a backup cannot be opened.

Restore:
```
gpg -d mmk-YYYY-MM-DD.dump.gpg > mmk.dump
pg_restore --no-owner --no-acl -d "$NEW_DATABASE_URL" mmk.dump
DATABASE_URL="$NEW_DATABASE_URL" python -m scripts.verify_backup    # in backend/
```

## Errors (`app/monitoring.py`)
Set `SENTRY_DSN` on the API to send server errors to Sentry. Nothing personal is sent: no request bodies
(entries, letters, questions), no cookies or Authorization headers, no local variables, no user details.
Errors the app recovers from (scheduled work, email retries) are logged as `[scheduled …]` / `[health …]`
and reported too.

## Speed
Prolog answers are cached in memory by a hash of everything Prolog is given (rules, facts, goal), so the
same question is answered once; any new entry, policy version, beneficiary or day is a new question.

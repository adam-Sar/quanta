# Database migrations

Alembic reads `DATABASE_URL` from `app.core.config.Settings` and targets `app.db.base.Base.metadata`.

Run pending migrations with:

```bash
alembic upgrade head
```

Never put credentials in `alembic.ini`.

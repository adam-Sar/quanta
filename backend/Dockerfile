FROM python:3.12-slim AS builder

ENV PYTHONDONTWRITEBYTECODE=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DEFAULT_TIMEOUT=180 \
    PIP_RETRIES=10

WORKDIR /build

RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"

COPY pyproject.toml README.md ./
RUN python -c "import tomllib, subprocess, sys; deps = tomllib.load(open('pyproject.toml', 'rb'))['project']['dependencies']; subprocess.check_call([sys.executable, '-m', 'pip', 'install', '--no-cache-dir', 'setuptools>=75', *deps])"

COPY app ./app
COPY alembic.ini ./
COPY migrations ./migrations

RUN pip install --no-cache-dir --no-deps --no-build-isolation . \
    && pip uninstall -y pip setuptools \
    && rm -rf /root/.cache /tmp/*

FROM python:3.12-slim AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/opt/venv/bin:$PATH" \
    MALLOC_ARENA_MAX=2 \
    POLARS_MAX_THREADS=2

WORKDIR /app

RUN addgroup --system datalint \
    && adduser --system --ingroup datalint datalint \
    && mkdir -p /app/var/storage \
    && chown -R datalint:datalint /app

COPY --from=builder /opt/venv /opt/venv
COPY --chown=datalint:datalint app ./app
COPY --chown=datalint:datalint alembic.ini ./
COPY --chown=datalint:datalint migrations ./migrations

USER datalint

EXPOSE 8000

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]

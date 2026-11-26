FROM python:3.12-slim
WORKDIR /app
ENV PATH="/app/.venv/bin:$PATH" PYTHONPATH="/app/services/api" UV_LINK_MODE=copy
COPY pyproject.toml uv.lock ./
RUN --mount=type=secret,id=runtime_ca \
    if [ -s /run/secrets/runtime_ca ]; then export PIP_CERT=/run/secrets/runtime_ca SSL_CERT_FILE=/run/secrets/runtime_ca; fi && \
    pip install --no-cache-dir uv==0.13.9 && uv sync --frozen --no-dev --no-cache
COPY services ./services
COPY packages/contracts ./packages/contracts
COPY fixtures ./fixtures
RUN useradd --system pathstory
USER pathstory
EXPOSE 8000
CMD ["sh", "-c", "alembic -c services/api/alembic.ini upgrade head && exec uvicorn app.main:factory --factory --host 0.0.0.0 --port 8000 --no-access-log"]

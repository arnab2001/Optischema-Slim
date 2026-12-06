# PostgreSQL 18 with pg_stat_statements (bundled) and HypoPG, so index ideas can be
# tested against the planner during the demo.
FROM postgres:18.7@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328
RUN apt-get update \
    && apt-get install -y --no-install-recommends postgresql-18-hypopg \
    && rm -rf /var/lib/apt/lists/*
COPY workload/ /showcase/workload/
COPY workload.sh locks.sh /showcase/
COPY seed.sql /docker-entrypoint-initdb.d/01-seed.sql

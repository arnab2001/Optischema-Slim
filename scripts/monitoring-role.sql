-- Create a least-privilege login role for OptiSchema.
--
-- Run it as an administrator, connected to the database OptiSchema will watch:
--
--   psql "postgresql://ADMIN@HOST:5432/app_db" \
--     -v password='a-strong-password' -f scripts/monitoring-role.sql
--
-- Optional variables:
--   -v role=NAME          Role name. Default: optischema_monitor
--   -v hypopg=on          Also create the hypopg extension so suggested indexes can be
--                         tested. Needs hypopg installed on the server.
--   -v explain_schema=S   Also grant SELECT on every table in schema S, so EXPLAIN and
--                         index suggestions work. This lets the role read that schema's
--                         data. Leave it out if you only need tracking and the Monitor.
--
-- The role can read statistics for every role (pg_monitor includes pg_read_all_stats)
-- and confirm the database identity (pg_control_system). It cannot change data or schema.
-- Running the script again updates the password and keeps the grants.

\set ON_ERROR_STOP on

\if :{?role}
\else
  \set role optischema_monitor
\endif

\if :{?password}
\else
  -- Stops the script with a non-zero exit status.
  DO $$ BEGIN RAISE EXCEPTION 'Set a password: psql -v password=... -f scripts/monitoring-role.sql'; END $$;
\endif

SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', :'role', :'password')
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = :'role') \gexec

SELECT format('ALTER ROLE %I LOGIN PASSWORD %L', :'role', :'password') \gexec

-- Statistics for every role, including pg_read_all_stats.
GRANT pg_monitor TO :"role";

SELECT format('GRANT CONNECT ON DATABASE %I TO %I', current_database(), :'role') \gexec

-- Lets OptiSchema confirm it is still reading the same database before comparing windows.
GRANT EXECUTE ON FUNCTION pg_catalog.pg_control_system() TO :"role";

-- pg_stat_statements must be created in this database. This needs the library in
-- shared_preload_libraries; see docs/connect-database.md.
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;

\if :{?hypopg}
\else
  \set hypopg off
\endif
\if :hypopg
  CREATE EXTENSION IF NOT EXISTS hypopg;
\endif

\if :{?explain_schema}
  SELECT format('GRANT USAGE ON SCHEMA %I TO %I', :'explain_schema', :'role') \gexec
  SELECT format('GRANT SELECT ON ALL TABLES IN SCHEMA %I TO %I', :'explain_schema', :'role') \gexec
\endif

-- PostgreSQL 14 and earlier let every role create objects in the public schema.
SELECT CASE WHEN has_schema_privilege(:'role', 'public', 'CREATE')
  THEN 'WARNING: ' || :'role' || ' can create objects in schema public. On PostgreSQL 14 and earlier, '
       || 'run REVOKE CREATE ON SCHEMA public FROM PUBLIC after checking that your applications do not rely on it.'
  ELSE 'OK: ' || :'role' || ' cannot create objects in schema public.'
END AS schema_public_check \gset
\echo :schema_public_check

\echo 'Done. Connect OptiSchema as' :role 'to database' :DBNAME

#!/bin/sh
# Live traffic for the showcase: six services, each with its own application name, in
# waves so the load chart has shape. Runs until the container stops.
set -u
export PGHOST="${PGHOST:-postgres}" PGUSER="${PGUSER:-postgres}" PGDATABASE="${PGDATABASE:-optischema_showcase}"
until pg_isready -q; do sleep 1; done
until psql -Atqc "SELECT 1 FROM pg_extension WHERE extname = 'hypopg'" | grep -q 1; do sleep 2; done

service() { # name script "client counts per wave" [extra pgbench args]
  name=$1 script=$2 waves=$3; shift 3
  while true; do
    for clients in $waves; do
      PGAPPNAME=$name pgbench -n -c "$clients" -T "${WAVE_SECONDS:-90}" -f "/showcase/workload/$script" "$@" >/dev/null 2>&1 || sleep 5
    done
  done
}

service checkout-api checkout.sql "3 5 8 4 2" &
service catalog-api catalog.sql "2 3 4 3" -R 120 &
service search-api search.sql "1 2 3 1" &
service customer-portal portal.sql "1 2 2 1" -R 15 &
service reporting reporting.sql "1 1 2 1" &
service events-ingest events.sql "2 2 3 2" -R 200 &
echo "Workload running: checkout-api, catalog-api, search-api, customer-portal, reporting, events-ingest."
wait

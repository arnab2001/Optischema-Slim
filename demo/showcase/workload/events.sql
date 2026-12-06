-- events-ingest: clickstream writes.
\set cid random(1, 100000)
INSERT INTO events (session_token, customer_id, kind, payload) VALUES (md5(random()::text), :cid, 'view', repeat('z', 60));

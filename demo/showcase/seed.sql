-- OptiSchema showcase: a small shop with the problems a real one accumulates.
-- Every finding the demo shows comes from this schema and the live workload; nothing
-- in OptiSchema's history is fabricated.
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;
CREATE EXTENSION IF NOT EXISTS hypopg;

CREATE TABLE customers (
    id bigserial PRIMARY KEY,
    email text NOT NULL,            -- looked up by the customer portal, but not indexed
    full_name text NOT NULL,
    country text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE products (
    id bigserial PRIMARY KEY,
    sku text NOT NULL UNIQUE,
    name text NOT NULL,             -- searched with ILIKE '%term%' (a sequential scan)
    category text NOT NULL,
    price numeric(10,2) NOT NULL
);
CREATE TABLE inventory (
    product_id bigint PRIMARY KEY REFERENCES products(id),
    on_hand int NOT NULL
);
CREATE TABLE orders (
    id bigserial PRIMARY KEY,
    customer_id bigint NOT NULL REFERENCES customers(id),
    status text NOT NULL,
    total numeric(12,2) NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT now(),
    note text
);
CREATE TABLE order_items (
    id bigserial PRIMARY KEY,
    order_id bigint NOT NULL,       -- no foreign key and no index: joins scan this table
    product_id bigint NOT NULL,     -- no foreign key
    quantity int NOT NULL,
    unit_price numeric(10,2) NOT NULL
);
CREATE TABLE payments (
    id bigserial PRIMARY KEY,
    order_id bigint NOT NULL,       -- no foreign key
    amount numeric(12,2) NOT NULL,
    provider text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
-- Clickstream with autovacuum off: heavy updates leave it bloated.
CREATE TABLE events (
    id bigserial PRIMARY KEY,
    session_token text NOT NULL,
    customer_id bigint,
    kind text NOT NULL,
    payload text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
) WITH (autovacuum_enabled = false);

INSERT INTO customers (email, full_name, country, created_at)
SELECT 'customer' || g || '@example.com', 'Customer ' || g,
       (ARRAY['IN','US','DE','GB','SG','BR'])[1 + g % 6], now() - (g % 720) * interval '1 hour'
FROM generate_series(1, 100000) g;

INSERT INTO products (sku, name, category, price)
SELECT 'SKU-' || g,
       (ARRAY['Linen','Wool','Cotton','Leather','Canvas','Denim'])[1 + g % 6] || ' ' ||
       (ARRAY['shirt','jacket','bag','shoe','scarf','hat','belt','sock'])[1 + g % 8] || ' ' || g,
       (ARRAY['apparel','footwear','accessories','outdoor'])[1 + g % 4], 5 + (g % 400)
FROM generate_series(1, 10000) g;
INSERT INTO inventory SELECT id, 50 + id % 200 FROM products;

INSERT INTO orders (customer_id, status, total, created_at)
SELECT 1 + (g::bigint * 7919) % 100000, (ARRAY['paid','paid','paid','shipped','refunded'])[1 + g % 5],
       10 + (g % 900), now() - (g % 2160) * interval '20 minutes'
FROM generate_series(1, 600000) g;
INSERT INTO order_items (order_id, product_id, quantity, unit_price)
SELECT 1 + g % 600000, 1 + (g * 31) % 10000, 1 + g % 3, 5 + g % 400
FROM generate_series(1, 1500000) g;
INSERT INTO payments (order_id, amount, provider, created_at)
SELECT id, total, (ARRAY['card','upi','wallet'])[1 + id % 3], created_at FROM orders;

INSERT INTO events (session_token, customer_id, kind, payload, created_at)
SELECT md5(g::text), 1 + g % 100000, (ARRAY['view','click','cart','search'])[1 + g % 4],
       repeat('x', 60), now() - (g % 10000) * interval '1 minute'
FROM generate_series(1, 1200000) g;
-- Half the rows rewritten with autovacuum off: dead tuples the Health page reports.
UPDATE events SET payload = repeat('y', 60) WHERE id % 2 = 0;

-- Indexes a team adds over time: one never used, one redundant, one low-cardinality.
CREATE INDEX events_session_token_idx ON events (session_token);       -- nothing queries it
CREATE INDEX orders_customer_idx ON orders (customer_id);
CREATE INDEX orders_customer_created_idx ON orders (customer_id, created_at); -- covers the one above
CREATE INDEX orders_status_idx ON orders (status);                     -- five distinct values

-- Used only by the lock scenarios (locks.sh), so held locks never stall the traffic.
CREATE TABLE subscriptions (
    id bigserial PRIMARY KEY,
    customer_id bigint NOT NULL REFERENCES customers(id),
    plan text NOT NULL,
    renews_at timestamptz NOT NULL
);
INSERT INTO subscriptions (customer_id, plan, renews_at)
SELECT g, (ARRAY['basic','plus','pro'])[1 + g % 3], now() + (g % 30) * interval '1 day'
FROM generate_series(1, 5000) g;
CREATE TABLE ledger (
    id bigserial PRIMARY KEY,
    account text NOT NULL,
    amount numeric(12,2) NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

ANALYZE customers, subscriptions, products, inventory, orders, order_items, payments, events;
SELECT pg_stat_statements_reset();

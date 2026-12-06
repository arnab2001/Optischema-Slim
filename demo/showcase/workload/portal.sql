-- customer-portal: "my orders" by email. customers.email has no index.
\set c random(1, 100000)
SELECT o.id, o.status, o.total, o.created_at
FROM customers c JOIN orders o ON o.customer_id = c.id
WHERE c.email = 'customer' || :c || '@example.com'
ORDER BY o.created_at DESC LIMIT 10;

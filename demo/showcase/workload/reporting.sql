-- reporting: revenue by category for the last week. order_items.order_id has no index.
SELECT p.category, date_trunc('day', o.created_at) AS day, sum(oi.quantity * oi.unit_price) AS revenue
FROM orders o
JOIN order_items oi ON oi.order_id = o.id
JOIN products p ON p.id = oi.product_id
WHERE o.created_at > now() - interval '7 days'
GROUP BY 1, 2 ORDER BY 2 DESC, 3 DESC;

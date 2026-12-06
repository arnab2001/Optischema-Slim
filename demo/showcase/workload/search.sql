-- search-api: substring search, which no B-tree index can serve.
\set n random(1, 9999)
SELECT id, name, price FROM products WHERE name ILIKE '%' || :n || '%' ORDER BY price LIMIT 20;

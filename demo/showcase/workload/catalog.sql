-- catalog-api: product pages and category listings.
\set pid random(1, 9990)
SELECT p.id, p.name, p.price, i.on_hand FROM products p JOIN inventory i ON i.product_id = p.id WHERE p.id = :pid;
SELECT id, name, price FROM products WHERE category = 'footwear' ORDER BY price LIMIT 24;

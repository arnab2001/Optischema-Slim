-- checkout-api: place an order, reserve stock, take payment.
\set cid random(1, 100000)
\set pid random(1, 9990)
\set qty random(1, 3)
BEGIN;
INSERT INTO orders (customer_id, status, total) VALUES (:cid, 'paid', 0) RETURNING id \gset
INSERT INTO order_items (order_id, product_id, quantity, unit_price)
  SELECT :id, :pid, :qty, price FROM products WHERE id = :pid;
UPDATE inventory SET on_hand = on_hand - :qty WHERE product_id = :pid;
UPDATE orders SET total = (SELECT sum(quantity * unit_price) FROM order_items WHERE order_id = :id) WHERE id = :id;
INSERT INTO payments (order_id, amount, provider) SELECT id, total, 'card' FROM orders WHERE id = :id;
COMMIT;

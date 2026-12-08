import { expect, test } from "bun:test";
import { createHmac } from "node:crypto";
import { openDb } from "../src/db.ts";
import { handlePaymentWebhook } from "../src/webhooks/payments.ts";

const sign = (body: string) => createHmac("sha256", "test-secret").update(body).digest("hex");

test("a captured payment credits the seller", async () => {
  const db = openDb();
  db.query("INSERT INTO orders (id, seller_id, amount_cents) VALUES (5531, 1182, 420000)").run();
  const body = JSON.stringify({ id: "evt_1", type: "payment.captured", data: { order_id: 5531, amount_cents: 420000 } });

  const res = await handlePaymentWebhook({ db, secret: "test-secret", notifySeller: async () => {}, log: () => {} }, body, sign(body));

  expect(res.status).toBe(200);
  expect(db.query("SELECT balance_cents FROM wallets WHERE seller_id = 1182").get()).toEqual({ balance_cents: 420000 });
});

test("a bad signature is refused", async () => {
  const db = openDb();
  const res = await handlePaymentWebhook({ db, secret: "test-secret", notifySeller: async () => {}, log: () => {} }, "{}", "nope");
  expect(res.status).toBe(401);
});

import type { Database } from "bun:sqlite";
import { createHmac, timingSafeEqual } from "node:crypto";
import { creditSeller } from "../wallet/credit.ts";

export interface Deps {
  db: Database;
  secret: string;
  notifySeller: (sellerId: number, orderId: number) => Promise<void>;
  log: (line: string) => void;
}

interface PaymentEvent {
  id: string;
  type: string;
  data: { order_id: number; amount_cents: number };
}

function verify(rawBody: string, signature: string, secret: string): boolean {
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  return signature.length === expected.length && timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
}

// POST /webhooks/payments, called by the payment provider when a payment is captured.
export async function handlePaymentWebhook(deps: Deps, rawBody: string, signature: string): Promise<{ status: number }> {
  if (!verify(rawBody, signature, deps.secret)) return { status: 401 };
  const event = JSON.parse(rawBody) as PaymentEvent;
  if (event.type !== "payment.captured") return { status: 200 };

  const order = deps.db.query("SELECT id, seller_id, amount_cents, status FROM orders WHERE id = ?").get(event.data.order_id) as
    | { id: number; seller_id: number; amount_cents: number; status: string }
    | null;
  if (!order) return { status: 404 };

  const entry = creditSeller(deps.db, order.seller_id, order.id, event.data.amount_cents);
  deps.log(`wallet credited seller=${order.seller_id} order=${order.id} amount_cents=${event.data.amount_cents} entry=${entry}`);
  deps.db.query("UPDATE orders SET status = 'paid' WHERE id = ?").run(order.id);

  await deps.notifySeller(order.seller_id, order.id);
  return { status: 200 };
}

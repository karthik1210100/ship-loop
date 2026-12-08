import type { Database } from "bun:sqlite";

// Adds one ledger entry and moves the seller's balance, together or not at all.
export function creditSeller(db: Database, sellerId: number, orderId: number, amountCents: number): number {
  let entryId = 0;
  db.transaction(() => {
    const entry = db
      .query("INSERT INTO wallet_entries (seller_id, order_id, amount_cents) VALUES (?, ?, ?) RETURNING id")
      .get(sellerId, orderId, amountCents) as { id: number };
    db.query(
      "INSERT INTO wallets (seller_id, balance_cents) VALUES (?, ?) ON CONFLICT(seller_id) DO UPDATE SET balance_cents = balance_cents + excluded.balance_cents",
    ).run(sellerId, amountCents);
    entryId = entry.id;
  })();
  return entryId;
}

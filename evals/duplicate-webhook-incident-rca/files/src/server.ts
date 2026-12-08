import { openDb } from "./db.ts";
import { notifySeller } from "./email.ts";
import { handlePaymentWebhook } from "./webhooks/payments.ts";

const db = openDb(process.env.DB_PATH ?? "payments.sqlite");
const log = (line: string) => console.log(`${new Date().toISOString()} INFO ${line}`);

Bun.serve({
  port: Number(process.env.PORT ?? 3000),
  routes: {
    "/webhooks/payments": {
      POST: async (req) => {
        const raw = await req.text();
        const event = JSON.parse(raw);
        log(`webhook received event=${event.id} type=${event.type} order=${event.data?.order_id} attempt=${req.headers.get("x-delivery-attempt")}`);
        const { status } = await handlePaymentWebhook({ db, secret: process.env.WEBHOOK_SECRET!, notifySeller, log }, raw, req.headers.get("x-signature") ?? "");
        return new Response(null, { status });
      },
    },
  },
});

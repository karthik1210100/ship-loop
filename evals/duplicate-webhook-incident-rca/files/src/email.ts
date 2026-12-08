// Sends the "you've been paid" email through the SMTP relay. In production this takes 20 to 40 seconds.
export async function notifySeller(sellerId: number, orderId: number): Promise<void> {
  const started = Date.now();
  await fetch(process.env.SMTP_RELAY_URL!, { method: "POST", body: JSON.stringify({ template: "seller-paid", sellerId, orderId }) });
  console.log(`${new Date().toISOString()} INFO seller email sent seller=${sellerId} order=${orderId} duration_ms=${Date.now() - started}`);
}

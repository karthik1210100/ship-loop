# Stack recipes: one allowed and one refused test per stack

Each recipe shows the pair for the same rule: a customer refunds their own paid order; another customer cannot.

## Contents

- Rails API: RSpec request specs
- Rails: money service with idempotency and a lock
- React + TypeScript: Testing Library with msw
- Bun: bun test against a real server
- Playwright: one flow per role
- Running a suite that is already red

## Rails API: RSpec request specs

```ruby
# spec/requests/refunds_spec.rb
RSpec.describe "POST /orders/:id/refunds", type: :request do
  let(:owner) { create(:user) }
  let(:order) { create(:order, :paid, user: owner, amount_cents: 50_000) }

  it "refunds the paid amount" do
    post "/orders/#{order.id}/refunds", params: { amount_cents: 50_000 }, headers: auth_headers(owner)
    expect(response).to have_http_status(:created)
    expect(order.reload.refundable_cents).to eq(0)
  end

  it "returns 404 for another customer's order and moves nothing" do
    post "/orders/#{order.id}/refunds", params: { amount_cents: 50_000 }, headers: auth_headers(create(:user))
    expect(response).to have_http_status(:not_found)
    expect(order.reload.refundable_cents).to eq(50_000)
  end

  it "refuses more than was paid" do
    post "/orders/#{order.id}/refunds", params: { amount_cents: 60_000 }, headers: auth_headers(owner)
    expect(response).to have_http_status(:unprocessable_entity)
    expect(response.parsed_body["errors"]).to include(hash_including("amount_cents"))
  end
end
```

Stub the provider at HTTP with WebMock (`stub_request(:post, %r{api.provider.test/refunds})`), freeze time with
`travel_to`, assert jobs with `have_enqueued_job`. Never point a test at a live provider key.

## Rails: money service with idempotency and a lock

```ruby
it "creates one refund when the same key arrives twice" do
  2.times { Refunds::Create.call(order:, amount_cents: 10_000, idempotency_key: "k-1") }
  expect(order.refunds.count).to eq(1)
end

it "lets only one of two concurrent refunds through when together they exceed the paid amount" do
  threads = 2.times.map { Thread.new { Refunds::Create.call(order:, amount_cents: 30_000, idempotency_key: SecureRandom.uuid) rescue nil } }
  threads.each(&:join)
  expect(order.reload.refunds.sum(:amount_cents)).to eq(30_000)
end
```

The concurrency test needs a database that allows two connections (turn off transactional fixtures for that
example, or use a truncation strategy for it).

## React + TypeScript: Testing Library with msw

```tsx
// RefundButton.test.tsx
const server = setupServer(
  http.post("/api/orders/7/refunds", () => HttpResponse.json({ id: 1, state: "pending" }, { status: 201 })),
);

test("shows pending after a refund is accepted", async () => {
  render(<RefundButton orderId={7} amountCents={50000} />);
  await userEvent.click(screen.getByRole("button", { name: /refund/i }));
  expect(await screen.findByText(/refund pending/i)).toBeInTheDocument();
});

test("shows the server's message when the refund is refused", async () => {
  server.use(http.post("/api/orders/7/refunds", () => HttpResponse.json({ errors: [{ amount_cents: "is more than was paid" }] }, { status: 422 })));
  render(<RefundButton orderId={7} amountCents={60000} />);
  await userEvent.click(screen.getByRole("button", { name: /refund/i }));
  expect(await screen.findByText(/more than was paid/i)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: /refund/i })).toBeEnabled();
});
```

Go through the app's own API client in tests and code; a raw `fetch` in a component skips whatever the client adds
(session header, error reporting).

## Bun: bun test against a real server

```ts
import { afterAll, expect, test } from "bun:test";
import { createServer } from "../src/server.ts";

const server = createServer({ port: 0, db: ":memory:" });
afterAll(() => server.stop());
const url = (p: string) => new URL(p, server.url).toString();

test("owner refunds a paid order", async () => {
  const res = await fetch(url("/orders/1/refunds"), { method: "POST", headers: { authorization: "Bearer owner" }, body: JSON.stringify({ amountCents: 500 }) });
  expect(res.status).toBe(201);
});

test("another customer gets 404", async () => {
  const res = await fetch(url("/orders/1/refunds"), { method: "POST", headers: { authorization: "Bearer stranger" }, body: JSON.stringify({ amountCents: 500 }) });
  expect(res.status).toBe(404);
});
```

## Playwright: one flow per role

One end-to-end test per critical flow and side, with test accounts from the project's seeds, never real users:

```ts
test("customer refunds an order and sees it pending", async ({ page }) => { /* log in as the seeded customer */ });
test("admin sees the refund and its reason", async ({ page }) => { /* log in as the seeded admin */ });
test("customer cannot open another customer's order", async ({ page }) => {
  await page.goto("/orders/999");
  await expect(page.getByText(/not found/i)).toBeVisible();
});
```

## Running a suite that is already red

When the suite fails before your change, keep the set of failing tests, with the seed:

```bash
bundle exec rspec --seed 4242 --format failures > tmp/failing-before.txt || true
```

After the change, run the same command into `tmp/failing-after.txt` and compare the two files. New names are
regressions; names gone are fixes. Counts hide a fix that masks a new failure.

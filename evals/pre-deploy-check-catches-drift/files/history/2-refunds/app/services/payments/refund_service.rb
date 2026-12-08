module Payments
  class RefundService
    WEBHOOK_SECRET = ENV.fetch("REFUND_WEBHOOK_SECRET")

    def self.call(order:, amount_cents:, by:)
      raise ArgumentError, "more than was paid" if amount_cents > order.amount_cents - order.refunded_cents

      order.with_lock do
        Gateway.refund(order_id: order.id, amount_cents:, idempotency_key: "order-#{order.id}-refund-#{order.refunded_cents}")
        order.update!(refunded_cents: order.refunded_cents + amount_cents)
      end
    end
  end
end

module Payments
  class ChargeService
    API_KEY = ENV.fetch("PAYMENTS_API_KEY")

    def self.call(order:, source:)
      order.with_lock do
        return if order.paid?
        Gateway.charge(amount_cents: order.amount_cents, idempotency_key: "order-#{order.id}-charge", source:, api_key: API_KEY)
        order.update!(status: :paid)
      end
    end
  end
end

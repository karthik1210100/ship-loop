module Payments
  class ChargeService
    def self.call(order:, source:)
      order.with_lock do
        return order.payments.captured.first if order.paid?

        response = Gateway.charge(amount_cents: order.amount_cents, currency: order.currency,
                                  idempotency_key: "order-#{order.id}-charge", source:)
        payment = order.payments.create!(provider_ref: response.body["id"], amount_cents: order.amount_cents, state: :captured)
        order.update!(status: :paid)
        payment
      end
    end
  end
end

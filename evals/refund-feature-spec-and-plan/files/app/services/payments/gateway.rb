module Payments
  # Thin wrapper over the payment provider's HTTP API (live keys in production, sandbox in staging).
  class Gateway
    BASE = ENV.fetch("PAYMENTS_BASE_URL")

    def self.charge(amount_cents:, currency:, idempotency_key:, source:)
      post("/v1/charges", { amount: amount_cents, currency:, source: }, idempotency_key)
    end

    def self.post(path, body, idempotency_key)
      Faraday.post("#{BASE}#{path}", body.to_json,
                   "Authorization" => "Bearer #{ENV.fetch("PAYMENTS_API_KEY")}",
                   "Idempotency-Key" => idempotency_key,
                   "Content-Type" => "application/json")
    end
  end
end

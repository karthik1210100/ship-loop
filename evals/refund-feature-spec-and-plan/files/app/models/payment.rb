class Payment < ApplicationRecord
  belongs_to :order
  # provider_ref is the payment provider's id; amount_cents is what was captured
  enum state: { pending: 0, captured: 1, failed: 2 }
end

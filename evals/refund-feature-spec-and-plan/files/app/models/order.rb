class Order < ApplicationRecord
  belongs_to :customer, class_name: "User"
  belongs_to :seller, class_name: "User"
  has_many :payments

  # pending_payment -> paid -> in_progress -> delivered -> completed; cancelled from pending_payment or paid
  enum status: { pending_payment: 0, paid: 1, in_progress: 2, delivered: 3, completed: 4, cancelled: 5 }

  validates :amount_cents, numericality: { only_integer: true, greater_than: 0 }

  def start_work!(by:)
    raise Pundit::NotAuthorizedError unless by == seller
    update!(status: :in_progress, started_at: Time.current)
  end
end

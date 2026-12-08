class User < ApplicationRecord
  enum role: { customer: 0, seller: 1, admin: 2 }
  has_many :orders, foreign_key: :customer_id
  has_many :sales, class_name: "Order", foreign_key: :seller_id
end

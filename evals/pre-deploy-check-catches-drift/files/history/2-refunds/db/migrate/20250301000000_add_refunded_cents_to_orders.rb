class AddRefundedCentsToOrders < ActiveRecord::Migration[7.1]
  def change
    add_column :orders, :refunded_cents, :integer, null: false, default: 0
  end
end

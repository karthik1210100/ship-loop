class CreateOrders < ActiveRecord::Migration[7.1]
  def change
    create_table :orders do |t|
      t.bigint :customer_id, null: false
      t.integer :amount_cents, null: false
      t.integer :status, null: false, default: 0
      t.string :legacy_status
      t.timestamps
    end
  end
end

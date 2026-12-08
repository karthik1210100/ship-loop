ActiveRecord::Schema[7.1].define(version: 2025_02_10_000000) do
  create_table "users" do |t|
    t.string "email", null: false
    t.integer "role", default: 0, null: false
  end

  create_table "orders" do |t|
    t.bigint "customer_id", null: false
    t.bigint "seller_id", null: false
    t.integer "amount_cents", null: false
    t.string "currency", default: "INR", null: false
    t.integer "status", default: 0, null: false
    t.datetime "started_at"
    t.timestamps
  end

  create_table "payments" do |t|
    t.bigint "order_id", null: false
    t.string "provider_ref"
    t.integer "amount_cents", null: false
    t.integer "state", default: 0, null: false
    t.timestamps
    t.index ["provider_ref"], unique: true
  end
end

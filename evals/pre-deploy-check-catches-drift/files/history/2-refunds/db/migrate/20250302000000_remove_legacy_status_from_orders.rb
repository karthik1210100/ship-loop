class RemoveLegacyStatusFromOrders < ActiveRecord::Migration[7.1]
  def change
    remove_column :orders, :legacy_status, :string
  end
end

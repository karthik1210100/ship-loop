module Api
  module V1
    class OrdersController < ApplicationController
      before_action :authenticate_user!

      def index
        render json: OrderSerializer.new(current_user.orders.order(created_at: :desc)).serializable_hash
      end

      def show
        order = current_user.orders.find(params[:id])
        render json: OrderSerializer.new(order).serializable_hash
      end
    end
  end
end

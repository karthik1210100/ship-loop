class ApplicationController < ActionController::API
  include Pundit::Authorization
  rescue_from ActiveRecord::RecordNotFound do
    render json: { errors: [{ base: "not found" }] }, status: :not_found
  end
  rescue_from ActiveRecord::RecordInvalid do |e|
    render json: { errors: e.record.errors.map { |err| { err.attribute => err.message } } }, status: :unprocessable_entity
  end
end

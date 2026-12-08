module Api
  module V1
    module Admin
      class BaseController < ApplicationController
        before_action :authenticate_user!
        before_action { head :forbidden unless current_user.admin? }
      end
    end
  end
end

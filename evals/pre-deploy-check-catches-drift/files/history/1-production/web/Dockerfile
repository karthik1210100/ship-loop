FROM node:18 AS build
WORKDIR /web
ARG REACT_APP_API_URL
ENV REACT_APP_API_URL=$REACT_APP_API_URL
COPY . .
RUN yarn install --frozen-lockfile && yarn build

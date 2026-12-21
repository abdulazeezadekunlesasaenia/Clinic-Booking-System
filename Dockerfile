# syntax=docker/dockerfile:1

FROM node:22-alpine

ENV NODE_ENV=production
WORKDIR /app

# Install production dependencies first so Docker can cache this layer.
# umzug is a runtime dependency because `npm run db:migrate` is used on deploy.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

# Copy the application source.
COPY src ./src

# Run as the unprivileged user that ships with the official Node image.
USER node

EXPOSE 3000

# On startup: apply pending migrations, create the admin account if missing
# (the seed script is idempotent), then start the API.
# Assumes a single instance; for multiple replicas run migrations as a
# separate release/pre-deploy step instead.
CMD ["sh", "-c", "npm run db:migrate && npm run db:seed && npm start"]

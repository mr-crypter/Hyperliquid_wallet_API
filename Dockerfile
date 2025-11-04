FROM node:20-alpine

WORKDIR /app

# Install dependencies separately for better layer caching
COPY package*.json ./
RUN npm ci --only=production && npm cache clean --force

# Copy source
COPY src ./src
COPY postman ./postman

# Env (can be overridden at runtime)
ENV PORT=3000 \
    HYPERLIQUID_INFO_URL=https://api.hyperliquid.xyz/info \
    HL_TIMEOUT_MS=20000 \
    HL_RETRY_ATTEMPTS=3 \
    HL_RETRY_BASE_MS=400

EXPOSE 3000

CMD ["node", "src/server.js"]



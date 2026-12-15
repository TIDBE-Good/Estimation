# WhatsApp sender for the online app, on an always-on cloud server (Railway, Render, Fly.io, a VPS, ...).
# Set APP_URL and SENDER_KEY (Settings -> WhatsApp in the app) and give it a lasting disk at /data:
# the WhatsApp login lives there, so the phone does not have to be linked again after each restart.
FROM node:20-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY sender.mjs ./
ENV DATA_DIR=/data NODE_ENV=production
VOLUME ["/data"]
CMD ["node", "sender.mjs"]

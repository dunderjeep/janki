# janki on Railway (railway.json points here). The laptop doesn't use this file.
FROM node:22.22.1-bookworm-slim

WORKDIR /repo
ENV NEXT_TELEMETRY_DISABLED=1 \
    NEXT_DIST_DIR=.next-prod

# Install, then build: Railway's builder has the memory the laptop lacks.
COPY . .
RUN npm ci --no-audit --no-fund
RUN cd app && NODE_OPTIONS=--max-old-space-size=4096 npx next build --turbopack

ENV NODE_ENV=production \
    NODE_OPTIONS=--max-old-space-size=512
WORKDIR /repo/app
CMD ["sh", "-c", "exec node ../node_modules/next/dist/bin/next start --port ${PORT:-3001}"]

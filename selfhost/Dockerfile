FROM node:24-alpine
WORKDIR /app
RUN mkdir /data && chown node /data
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --include=optional --no-audit --no-fund && npm cache clean --force
COPY dist/ ./
COPY 001.sql ./
USER node
CMD ["node","--max-old-space-size=384","server.js"]

FROM node:24-alpine
WORKDIR /app
RUN mkdir /data && chown node /data
COPY node_modules ./node_modules
COPY dist/ ./
COPY 001.sql ./
USER node
CMD ["node","--max-old-space-size=384","server.js"]

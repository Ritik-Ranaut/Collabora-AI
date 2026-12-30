FROM node:22-alpine

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && chown -R node:node /app

COPY --chown=node:node . .

RUN mkdir -p /app/uploads && chown -R node:node /app/uploads

ENV NODE_ENV=production

EXPOSE 4000

USER node

CMD ["node", "src/server.js"]

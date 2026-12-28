FROM node:24-alpine
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci || npm install

COPY . .
RUN npm run build

ENV NODE_ENV=production
ENV PORT=3456
EXPOSE 3456

CMD ["node", "server/index.js"]

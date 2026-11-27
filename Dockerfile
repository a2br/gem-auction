FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000
COPY package.json server.js ./
COPY src ./src
COPY scripts/bundle.js ./scripts/bundle.js
COPY public ./public
EXPOSE 3000
CMD ["node", "server.js"]

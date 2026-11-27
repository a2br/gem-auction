FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000
COPY package.json server.ts ./
COPY src ./src
COPY scripts/bundle.ts ./scripts/bundle.ts
COPY public ./public
EXPOSE 3000
# The server strips the browser code's types with module.stripTypeScriptTypes,
# which Node 24 still calls experimental (it warns once at startup).
CMD ["node", "--disable-warning=ExperimentalWarning", "server.ts"]

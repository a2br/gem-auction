FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production PORT=3000
# The server (src/server), the game code (src/game) and the browser code it
# serves (src/client), with the page's files (public). No build step.
COPY package.json ./
COPY src ./src
COPY public ./public
EXPOSE 3000
# The server strips the browser code's types with module.stripTypeScriptTypes,
# which Node 24 still calls experimental (it warns once at startup).
CMD ["node", "--disable-warning=ExperimentalWarning", "src/server/main.ts"]

FROM node:24-bookworm-slim
WORKDIR /app
COPY server.mjs index.html admin.html card.js admin.js admin.css ./
EXPOSE 8080
CMD ["node", "server.mjs"]

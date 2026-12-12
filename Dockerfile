# حرب الاحترام — سيرفر Node صغير: يخدم اللعبة + غرف اللعب أونلاين (WebSocket)
FROM node:22-alpine
WORKDIR /app
COPY server.js index.html ./
ENV PORT=80 NODE_ENV=production
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1/healthz || exit 1
CMD ["node", "server.js"]

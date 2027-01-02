FROM node:24-bookworm-slim
WORKDIR /opt/unigpu
COPY package.json server.mjs ./
COPY lib/ ./lib/
COPY public/ ./public/
USER node
ENV UNIGPU_MODE=live UNIGPU_DATA=/data UNIGPU_HOST=0.0.0.0 PORT=8787
EXPOSE 8787
CMD ["node","server.mjs"]

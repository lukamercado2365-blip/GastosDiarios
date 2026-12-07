FROM node:24-bookworm-slim

WORKDIR /app

COPY package*.json ./
RUN npm ci \
    && npm install --global @expo/ngrok

COPY . .

EXPOSE 8081

CMD ["npx", "expo", "start", "--tunnel", "ngrok", "--port", "8081"]

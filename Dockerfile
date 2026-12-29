# One image: the server, and the dashboard it serves.
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY dashboard/package.json dashboard/
RUN npm ci
COPY dashboard dashboard
RUN npm run build

FROM node:24-slim
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY dashboard/package.json dashboard/
RUN npm ci --omit=dev -w server && npm cache clean --force
COPY server server
COPY --from=build /app/dashboard/dist dashboard/dist
USER node
WORKDIR /app/server
EXPOSE 4000
CMD ["node", "src/main.ts"]

# The whole app in one container: Express serves the built page and the API.
#   docker build -t atlas .
#   docker run -p 8080:8080 --env-file .env atlas
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY api ./api
COPY shared ./shared
COPY src/data ./src/data
COPY --from=build /app/dist ./dist
USER node
EXPOSE 8080
CMD ["npx", "tsx", "api/index.ts"]

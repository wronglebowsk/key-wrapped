FROM node:22-alpine AS build
WORKDIR /app
COPY package.json ./
COPY index.html ./
COPY css ./css
COPY js ./js
COPY userscript ./userscript
COPY tools/build.mjs ./tools/build.mjs
ARG APP_URL=http://localhost:8099/
RUN APP_URL="$APP_URL" npm run build

FROM nginx:1.27-alpine
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80

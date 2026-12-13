# Front web (React + Vite) servi par nginx, qui relaie aussi l'API comme le serveur de dev Vite :
#   /api/* -> backend:8080  (préfixe /api retiré)
#   /ai/*  -> ai:8000       (préfixe /ai retiré ; WebSocket de l'appel vocal et SSE du chat)
FROM node:22-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# VITE_API_URL vide : le navigateur appelle /api sur la même origine (nginx).
ENV VITE_API_URL=""
RUN npm run build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /src/dist /usr/share/nginx/html
EXPOSE 80

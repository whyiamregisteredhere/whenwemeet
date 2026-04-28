FROM node:20-alpine AS build
WORKDIR /app
ARG VITE_API_BASE_URL=http://localhost:8080
ARG VITE_APP_BASE_URL=http://localhost:5173
ARG VITE_ANALYTICS_ENABLED=false
ARG VITE_GA_MEASUREMENT_ID=
ARG VITE_ANALYTICS_RESPECT_DNT=true
ENV VITE_API_BASE_URL=${VITE_API_BASE_URL}
ENV VITE_APP_BASE_URL=${VITE_APP_BASE_URL}
ENV VITE_ANALYTICS_ENABLED=${VITE_ANALYTICS_ENABLED}
ENV VITE_GA_MEASUREMENT_ID=${VITE_GA_MEASUREMENT_ID}
ENV VITE_ANALYTICS_RESPECT_DNT=${VITE_ANALYTICS_RESPECT_DNT}
COPY package.json package-lock.json* ./
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build

FROM nginx:1.29-alpine
RUN addgroup -g 1001 -S appgrp && adduser -u 1001 -S appusr -G appgrp
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
RUN chown -R appusr:appgrp /usr/share/nginx/html /var/cache/nginx /var/log/nginx \
    && touch /var/run/nginx.pid && chown appusr:appgrp /var/run/nginx.pid
USER appusr
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s --retries=3 CMD wget -qO- http://localhost:80/ || exit 1
CMD ["nginx", "-g", "daemon off;"]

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
RUN npm install
COPY . .
RUN npm run build

FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]

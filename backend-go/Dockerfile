FROM golang:1.25-alpine AS builder
WORKDIR /src
COPY go.mod go.sum* ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 GOOS=linux go build -o /out/server ./cmd/server

FROM alpine:3.23
RUN apk add --no-cache tzdata && adduser -D app && mkdir -p /data && chown -R app:app /data
WORKDIR /app
COPY --from=builder /out/server /app/server
COPY --from=builder /src/migrations /app/migrations
USER app
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://localhost:8080/readyz || exit 1
CMD ["/app/server"]

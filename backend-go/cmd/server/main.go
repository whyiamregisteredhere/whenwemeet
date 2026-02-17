package main

import (
	"context"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"strings"
	"time"
	_ "time/tzdata"

	"commontime-go/internal/config"
	"commontime-go/internal/db"
	"commontime-go/internal/handlers"
	"commontime-go/internal/middleware"
	"commontime-go/internal/repository"
	"commontime-go/internal/service"

	"github.com/gin-contrib/cors"
	"github.com/gin-gonic/gin"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))

	cfg, err := config.Load()
	if err != nil {
		logger.Error("failed to load config", "error", err)
		os.Exit(1)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	pool, err := db.Connect(ctx, cfg.DatabaseURL)
	if err != nil {
		logger.Error("failed to connect db", "error", err)
		os.Exit(1)
	}
	defer pool.Close()

	migrationPath, err := resolveMigrationPath()
	if err != nil {
		logger.Error("failed to find migration file", "error", err)
		os.Exit(1)
	}

	if len(os.Args) > 1 {
		switch strings.ToLower(os.Args[1]) {
		case "migrate":
			if len(os.Args) < 3 || strings.ToLower(os.Args[2]) != "up" {
				logger.Error("usage", "command", "server migrate up")
				os.Exit(1)
			}
			if err := db.RunMigrations(context.Background(), pool, migrationPath); err != nil {
				logger.Error("migration failed", "error", err)
				os.Exit(1)
			}
			logger.Info("migrations complete")
			return
		case "cleanup":
			repo := repository.NewPostgresRepo(pool)
			if err := repo.CleanupExpired(context.Background()); err != nil {
				logger.Error("cleanup failed", "error", err)
				os.Exit(1)
			}
			logger.Info("cleanup complete")
			return
		}
	}

	if err := db.RunMigrations(context.Background(), pool, migrationPath); err != nil {
		logger.Error("startup migration failed", "error", err)
		os.Exit(1)
	}

	repo := repository.NewPostgresRepo(pool)
	svc := service.New(repo)
	h := handlers.New(svc)

	gin.SetMode(gin.ReleaseMode)
	r := gin.New()
	r.Use(gin.Recovery())
	r.Use(middleware.RequestLog(logger))
	if err := r.SetTrustedProxies(cfg.TrustedProxies); err != nil {
		logger.Error("invalid TRUSTED_PROXIES value", "error", err)
		os.Exit(1)
	}
	limiter := middleware.NewRateLimiter(cfg.RateLimitRPS, cfg.RateLimitBurst)
	r.Use(middleware.MaxBodyBytes(cfg.MaxBodyBytes))
	r.Use(limiter.Middleware())
	r.Use(cors.New(cors.Config{
		AllowOrigins:     cfg.CORSOrigins,
		AllowMethods:     []string{"GET", "POST", "PUT", "OPTIONS"},
		AllowHeaders:     []string{"Content-Type"},
		AllowCredentials: false,
		MaxAge:           12 * time.Hour,
	}))

	h.Register(r)

	addr := fmt.Sprintf(":%s", cfg.ServerPort)
	logger.Info("starting server", "addr", addr)
	if err := r.Run(addr); err != nil {
		logger.Error("server error", "error", err)
		os.Exit(1)
	}
}

func resolveMigrationPath() (string, error) {
	candidates := []string{
		"migrations/0001_init.sql",
		filepath.Join("backend-go", "migrations", "0001_init.sql"),
		"/app/migrations/0001_init.sql",
	}
	for _, p := range candidates {
		if _, err := os.Stat(p); err == nil {
			return p, nil
		}
	}
	return "", fmt.Errorf("migration file not found")
}

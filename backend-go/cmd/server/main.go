package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	_ "time/tzdata"

	"commontime-go/internal/backup"
	"commontime-go/internal/config"
	"commontime-go/internal/db"
	"commontime-go/internal/handlers"
	"commontime-go/internal/middleware"
	"commontime-go/internal/repository"
	"commontime-go/internal/service"

	"github.com/gin-contrib/cors"
	"github.com/gin-gonic/gin"
	"github.com/gin-gonic/gin/binding"
)

func main() {
	logger := slog.New(slog.NewJSONHandler(os.Stdout, nil))

	cfg, err := config.Load()
	if err != nil {
		logger.Error("failed to load config", "error", err)
		os.Exit(1)
	}

	command := ""
	if len(os.Args) > 1 {
		command = strings.ToLower(os.Args[1])
	}

	var repo repository.EventRepository
	var fileRepo *repository.FileRepo
	feedbackRepo, err := repository.NewFileFeedbackRepo(cfg.FeedbackStorePath)
	if err != nil {
		logger.Error("failed to initialize feedback repository", "error", err, "path", cfg.FeedbackStorePath)
		os.Exit(1)
	}
	if cfg.StorageBackend == "postgres" {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()

		pool, err := db.Connect(ctx, cfg.DatabaseURL)
		if err != nil {
			logger.Error("failed to connect db", "error", err)
			os.Exit(1)
		}
		defer pool.Close()

		migrationPaths, err := resolveMigrationPaths()
		if err != nil {
			logger.Error("failed to find migration files", "error", err)
			os.Exit(1)
		}

		if command == "migrate" {
			if len(os.Args) < 3 || strings.ToLower(os.Args[2]) != "up" {
				logger.Error("usage", "command", "server migrate up")
				os.Exit(1)
			}
			for _, migrationPath := range migrationPaths {
				if err := db.RunMigrations(context.Background(), pool, migrationPath); err != nil {
					logger.Error("migration failed", "error", err, "path", migrationPath)
					os.Exit(1)
				}
			}
			logger.Info("migrations complete")
			return
		}

		for _, migrationPath := range migrationPaths {
			if err := db.RunMigrations(context.Background(), pool, migrationPath); err != nil {
				logger.Error("startup migration failed", "error", err, "path", migrationPath)
				os.Exit(1)
			}
		}
		repo = repository.NewPostgresRepo(pool)
	} else {
		fileRepo, err = repository.NewFileRepo(cfg.FileRepoPath, cfg.FileRepoMaxEvents, repository.FileRepoOptions{
			WALPath:     cfg.FileRepoWALPath,
			WALMaxBytes: cfg.FileRepoWALMaxBytes,
		})
		if err != nil {
			logger.Error("failed to initialize file repository", "error", err, "path", cfg.FileRepoPath)
			os.Exit(1)
		}
		repo = fileRepo
		if command == "migrate" {
			logger.Info("migrations skipped", "reason", "STORAGE_BACKEND=file")
			return
		}
	}

	if command == "cleanup" {
		if err := repo.CleanupExpired(context.Background()); err != nil {
			logger.Error("cleanup failed", "error", err)
			os.Exit(1)
		}
		logger.Info("cleanup complete")
		return
	}

	if fileRepo != nil {
		backup.StartFileRepoSync(context.Background(), logger, backup.FileRepoSyncConfig{
			Enabled:       cfg.FileRepoSyncEnabled,
			Target:        cfg.FileRepoSyncTarget,
			SnapshotEvery: cfg.FileRepoSnapshotSyncEvery,
			WALEvery:      cfg.FileRepoWALSyncEvery,
		}, fileRepo.StatePath(), fileRepo.WALPath())
	}

	svc := service.New(repo)
	runtimeMetrics := middleware.NewRuntimeMetrics(middleware.RuntimeMetricsOptions{
		StreamShedInFlightThreshold: cfg.RuntimeStreamShedInFlight,
	})
	h := handlers.NewWithOptions(svc, handlers.HandlerOptions{
		TurnstileEnabled:           cfg.TurnstileEnabled,
		TurnstileSecretKey:         cfg.TurnstileSecretKey,
		TurnstileExpectedHostname:  cfg.TurnstileExpectedHostname,
		TurnstileRequireOnCreate:   cfg.TurnstileRequireOnCreate,
		TurnstileRequireOnJoin:     cfg.TurnstileRequireOnJoin,
		TurnstileRequireOnFeedback: cfg.TurnstileRequireOnFeedback,
		StreamSoftPerEvent:         cfg.StreamSoftPerEvent,
		StreamSoftGlobal:           cfg.StreamSoftGlobal,
		StreamDegradedPerEvent:     cfg.StreamDegradedPerEvent,
		StreamDegradedGlobal:       cfg.StreamDegradedGlobal,
		StreamMaxPerEvent:          cfg.StreamMaxPerEvent,
		StreamMaxGlobal:            cfg.StreamMaxGlobal,
		StreamRetryAfter:           cfg.StreamRetryAfter,
		StreamDegradedTimeout:      cfg.StreamDegradedTimeout,
		StreamDegradedRetry:        cfg.StreamDegradedRetry,
		StreamForceDisableLive:     !cfg.StreamLiveUpdatesEnabled,
		StreamAutoDisable429Count:  cfg.StreamAutoDisable429Count,
		StreamAutoDisable429Window: cfg.StreamAutoDisable429Window,
		StreamAutoDisableDuration:  cfg.StreamAutoDisableDuration,
		HealthRuntimeToken:         cfg.HealthRuntimeToken,
		RuntimeMetrics:             runtimeMetrics,
		RuntimeStreamShedRetry:     cfg.RuntimeStreamShedRetry,
		LockIdempotencyTTL:         cfg.LockIdempotencyTTL,
		FeedbackRepo:               feedbackRepo,
	})

	binding.EnableDecoderDisallowUnknownFields = true
	gin.SetMode(gin.ReleaseMode)
	r := gin.New()
	r.Use(gin.Recovery())
	r.Use(middleware.RequestLog(logger))
	r.Use(middleware.SecurityHeaders())
	r.Use(runtimeMetrics.Middleware())
	if err := r.SetTrustedProxies(cfg.TrustedProxies); err != nil {
		logger.Error("invalid TRUSTED_PROXIES value", "error", err)
		os.Exit(1)
	}
	limiter := middleware.NewRateLimiterWithOptions(middleware.RateLimiterOptions{
		ReadRPS:     cfg.RateLimitReadRPS,
		ReadBurst:   cfg.RateLimitReadBurst,
		WriteRPS:    cfg.RateLimitWriteRPS,
		WriteBurst:  cfg.RateLimitWriteBurst,
		StreamRPS:   cfg.RateLimitStreamRPS,
		StreamBurst: cfg.RateLimitStreamBurst,
	})
	r.Use(middleware.MaxBodyBytes(cfg.MaxBodyBytes))
	r.Use(limiter.Middleware())
	r.Use(cors.New(cors.Config{
		AllowOrigins:     cfg.CORSOrigins,
		AllowMethods:     []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowHeaders:     []string{"Content-Type", "X-Participant-Id", "X-Edit-Token", "X-Organizer-Token", "X-Idempotency-Key"},
		AllowCredentials: true,
		MaxAge:           12 * time.Hour,
	}))

	h.Register(r)

	addr := fmt.Sprintf(":%s", cfg.ServerPort)
	logger.Info("starting server", "addr", addr, "storage_backend", cfg.StorageBackend)

	srv := &http.Server{
		Addr:    addr,
		Handler: r,
	}

	go func() {
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			logger.Error("server error", "error", err)
			os.Exit(1)
		}
	}()

	quit := make(chan os.Signal, 1)
	signal.Notify(quit, syscall.SIGINT, syscall.SIGTERM)
	sig := <-quit
	logger.Info("shutting down server", "signal", sig.String())

	shutdownCtx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	if err := srv.Shutdown(shutdownCtx); err != nil {
		logger.Error("server forced to shutdown", "error", err)
		os.Exit(1)
	}
	logger.Info("server stopped gracefully")
}

func resolveMigrationPaths() ([]string, error) {
	files := []string{
		"0001_init.sql",
		"0002_participant_event_hides.sql",
		"0003_calendar_connections.sql",
		"0004_participant_finalize_notifications.sql",
	}
	paths := make([]string, 0, len(files))
	for _, file := range files {
		path, err := resolveMigrationPath(file)
		if err != nil {
			return nil, err
		}
		paths = append(paths, path)
	}
	return paths, nil
}

func resolveMigrationPath(file string) (string, error) {
	candidates := []string{
		filepath.Join("migrations", file),
		filepath.Join("backend-go", "migrations", file),
		filepath.Join("/app/migrations", file),
	}
	for _, p := range candidates {
		if _, err := os.Stat(p); err == nil {
			return p, nil
		}
	}
	return "", fmt.Errorf("migration file not found: %s", file)
}

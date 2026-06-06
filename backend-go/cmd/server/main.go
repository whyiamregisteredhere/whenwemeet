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
	var readinessChecker func(ctx context.Context) error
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

		migrationDir := resolveMigrationDir()
		migrations, err := db.DiscoverMigrations(migrationDir)
		if err != nil {
			logger.Error("failed to discover migration files", "error", err, "dir", migrationDir)
			os.Exit(1)
		}

		if command == "migrate" {
			subCmd := ""
			if len(os.Args) >= 3 {
				subCmd = strings.ToLower(os.Args[2])
			}
			switch subCmd {
			case "up":
				if err := db.MigrateUp(context.Background(), pool, migrations, logger); err != nil {
					logger.Error("migration failed", "error", err)
					os.Exit(1)
				}
				logger.Info("migrations complete")
			case "status":
				lines, err := db.MigrationStatus(context.Background(), pool, migrations)
				if err != nil {
					logger.Error("migration status failed", "error", err)
					os.Exit(1)
				}
				fmt.Println("Migration status:")
				for _, l := range lines {
					fmt.Println(l)
				}
			default:
				logger.Error("usage: server migrate up|status")
				os.Exit(1)
			}
			return
		}

		if err := db.MigrateUp(context.Background(), pool, migrations, logger); err != nil {
			logger.Error("startup migration failed", "error", err)
			os.Exit(1)
		}
		repo = repository.NewPostgresRepo(pool)
		readinessChecker = pool.Ping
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

	appCtx, appCancel := context.WithCancel(context.Background())
	defer appCancel()

	if fileRepo != nil {
		backup.StartFileRepoSync(appCtx, logger, backup.FileRepoSyncConfig{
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
		ReadinessChecker:           readinessChecker,
		BotInternalAPIToken:        cfg.BotInternalAPIToken,
	})

	binding.EnableDecoderDisallowUnknownFields = true
	gin.SetMode(gin.ReleaseMode)
	r := gin.New()
	r.Use(gin.Recovery())
	r.Use(middleware.RequestID())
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
	r.Use(middleware.CSRFOriginCheck(cfg.CORSOrigins))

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

func resolveMigrationDir() string {
	candidates := []string{
		"migrations",
		filepath.Join("backend-go", "migrations"),
		"/app/migrations",
	}
	for _, d := range candidates {
		if info, err := os.Stat(d); err == nil && info.IsDir() {
			return d
		}
	}
	return "migrations"
}

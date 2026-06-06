package config

import (
	"fmt"
	"net/url"
	"os"
	"strconv"
	"strings"
	"time"
)

type Config struct {
	ServerPort                 string
	StorageBackend             string
	DatabaseURL                string
	FileRepoPath               string
	FeedbackStorePath          string
	TurnstileEnabled           bool
	TurnstileSecretKey         string
	TurnstileExpectedHostname  string
	TurnstileRequireOnCreate   bool
	TurnstileRequireOnJoin     bool
	TurnstileRequireOnFeedback bool
	FileRepoMaxEvents          int
	FileRepoWALPath            string
	FileRepoWALMaxBytes        int64
	FileRepoSyncEnabled        bool
	FileRepoSyncTarget         string
	FileRepoSnapshotSyncEvery  time.Duration
	FileRepoWALSyncEvery       time.Duration
	CORSOrigins                []string
	TrustedProxies             []string
	RateLimitRPS               float64
	RateLimitBurst             int
	RateLimitReadRPS           float64
	RateLimitReadBurst         int
	RateLimitWriteRPS          float64
	RateLimitWriteBurst        int
	RateLimitStreamRPS         float64
	RateLimitStreamBurst       int
	MaxBodyBytes               int64
	StreamSoftPerEvent         int
	StreamSoftGlobal           int
	StreamDegradedPerEvent     int
	StreamDegradedGlobal       int
	StreamMaxPerEvent          int
	StreamMaxGlobal            int
	StreamRetryAfter           time.Duration
	StreamDegradedTimeout      time.Duration
	StreamDegradedRetry        time.Duration
	StreamLiveUpdatesEnabled   bool
	StreamAutoDisable429Count  int
	StreamAutoDisable429Window time.Duration
	StreamAutoDisableDuration  time.Duration
	RuntimeStreamShedInFlight  int
	RuntimeStreamShedRetry     time.Duration
	LockIdempotencyTTL         time.Duration
	HealthRuntimeToken         string
	BotInternalAPIToken        string
}

func Load() (Config, error) {
	baseRateLimitRPS := getEnvFloat("RATE_LIMIT_RPS", 5)
	baseRateLimitBurst := getEnvInt("RATE_LIMIT_BURST", 20)
	cfg := Config{
		ServerPort:                 getEnv("SERVER_PORT", "8080"),
		StorageBackend:             strings.ToLower(strings.TrimSpace(getEnv("STORAGE_BACKEND", "postgres"))),
		DatabaseURL:                os.Getenv("DATABASE_URL"),
		FileRepoPath:               strings.TrimSpace(getEnv("FILE_REPO_PATH", "data/events-store.json")),
		FeedbackStorePath:          strings.TrimSpace(getEnv("FEEDBACK_STORE_PATH", "data/feedback.jsonl")),
		TurnstileEnabled:           getEnvBool("TURNSTILE_ENABLED", false),
		TurnstileSecretKey:         strings.TrimSpace(os.Getenv("TURNSTILE_SECRET_KEY")),
		TurnstileExpectedHostname:  strings.TrimSpace(os.Getenv("TURNSTILE_EXPECTED_HOSTNAME")),
		TurnstileRequireOnCreate:   getEnvBool("TURNSTILE_REQUIRE_ON_CREATE", true),
		TurnstileRequireOnJoin:     getEnvBool("TURNSTILE_REQUIRE_ON_JOIN", true),
		TurnstileRequireOnFeedback: getEnvBool("TURNSTILE_REQUIRE_ON_FEEDBACK", false),
		FileRepoMaxEvents:          getEnvInt("FILE_REPO_MAX_EVENTS", 1000),
		FileRepoWALPath:            strings.TrimSpace(getEnv("FILE_REPO_WAL_PATH", "")),
		FileRepoWALMaxBytes:        int64(getEnvInt("FILE_REPO_WAL_MAX_BYTES", 8*1024*1024)),
		FileRepoSyncEnabled:        getEnvBool("FILE_REPO_SYNC_ENABLED", false),
		FileRepoSyncTarget:         strings.TrimSpace(getEnv("FILE_REPO_SYNC_TARGET", "")),
		FileRepoSnapshotSyncEvery:  getEnvDuration("FILE_REPO_SNAPSHOT_SYNC_EVERY", 10*time.Minute),
		FileRepoWALSyncEvery:       getEnvDuration("FILE_REPO_WAL_SYNC_EVERY", 1*time.Minute),
		CORSOrigins:                splitCSV(getEnv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173,http://localhost:4173,http://127.0.0.1:4173")),
		TrustedProxies:             splitCSV(getEnv("TRUSTED_PROXIES", "")),
		RateLimitRPS:               baseRateLimitRPS,
		RateLimitBurst:             baseRateLimitBurst,
		RateLimitReadRPS:           getEnvFloat("RATE_LIMIT_READ_RPS", baseRateLimitRPS),
		RateLimitReadBurst:         getEnvInt("RATE_LIMIT_READ_BURST", baseRateLimitBurst),
		RateLimitWriteRPS:          getEnvFloat("RATE_LIMIT_WRITE_RPS", 3),
		RateLimitWriteBurst:        getEnvInt("RATE_LIMIT_WRITE_BURST", 12),
		RateLimitStreamRPS:         getEnvFloat("RATE_LIMIT_STREAM_RPS", 3),
		RateLimitStreamBurst:       getEnvInt("RATE_LIMIT_STREAM_BURST", 12),
		MaxBodyBytes:               int64(getEnvInt("MAX_BODY_BYTES", 1048576)),
		StreamSoftPerEvent:         getEnvInt("STREAM_SOFT_PER_EVENT", 150),
		StreamSoftGlobal:           getEnvInt("STREAM_SOFT_GLOBAL", 3000),
		StreamDegradedPerEvent:     getEnvInt("STREAM_DEGRADED_PER_EVENT", 150),
		StreamDegradedGlobal:       getEnvInt("STREAM_DEGRADED_GLOBAL", 3000),
		StreamMaxPerEvent:          getEnvInt("STREAM_MAX_PER_EVENT", 200),
		StreamMaxGlobal:            getEnvInt("STREAM_MAX_GLOBAL", 5000),
		StreamRetryAfter:           getEnvDuration("STREAM_RETRY_AFTER", 2*time.Second),
		StreamDegradedTimeout:      getEnvDuration("STREAM_DEGRADED_TIMEOUT", 40*time.Second),
		StreamDegradedRetry:        getEnvDuration("STREAM_DEGRADED_RETRY", 3*time.Second),
		StreamLiveUpdatesEnabled:   getEnvBool("STREAM_LIVE_UPDATES_ENABLED", true),
		StreamAutoDisable429Count:  getEnvInt("STREAM_AUTO_DISABLE_429_COUNT", 120),
		StreamAutoDisable429Window: getEnvDuration("STREAM_AUTO_DISABLE_429_WINDOW", 1*time.Minute),
		StreamAutoDisableDuration:  getEnvDuration("STREAM_AUTO_DISABLE_DURATION", 5*time.Minute),
		RuntimeStreamShedInFlight:  getEnvInt("RUNTIME_STREAM_SHED_INFLIGHT", 300),
		RuntimeStreamShedRetry:     getEnvDuration("RUNTIME_STREAM_SHED_RETRY", 5*time.Second),
		LockIdempotencyTTL:         getEnvDuration("LOCK_IDEMPOTENCY_TTL", 10*time.Minute),
		HealthRuntimeToken:         strings.TrimSpace(os.Getenv("HEALTH_RUNTIME_TOKEN")),
		BotInternalAPIToken:        strings.TrimSpace(os.Getenv("BOT_INTERNAL_API_TOKEN")),
	}

	switch cfg.StorageBackend {
	case "filesystem", "fs":
		cfg.StorageBackend = "file"
	case "":
		cfg.StorageBackend = "postgres"
	}

	if cfg.StorageBackend != "postgres" && cfg.StorageBackend != "file" {
		return Config{}, fmt.Errorf("STORAGE_BACKEND must be 'postgres' or 'file'")
	}
	if cfg.StorageBackend == "postgres" && cfg.DatabaseURL == "" {
		return Config{}, fmt.Errorf("DATABASE_URL is required when STORAGE_BACKEND=postgres")
	}
	if cfg.StorageBackend == "file" && cfg.FileRepoPath == "" {
		return Config{}, fmt.Errorf("FILE_REPO_PATH is required when STORAGE_BACKEND=file")
	}
	if cfg.FileRepoMaxEvents <= 0 {
		return Config{}, fmt.Errorf("FILE_REPO_MAX_EVENTS must be > 0")
	}
	if cfg.FileRepoWALMaxBytes <= 0 {
		return Config{}, fmt.Errorf("FILE_REPO_WAL_MAX_BYTES must be > 0")
	}
	if cfg.FileRepoSnapshotSyncEvery <= 0 {
		return Config{}, fmt.Errorf("FILE_REPO_SNAPSHOT_SYNC_EVERY must be > 0")
	}
	if cfg.FileRepoWALSyncEvery <= 0 {
		return Config{}, fmt.Errorf("FILE_REPO_WAL_SYNC_EVERY must be > 0")
	}
	if cfg.FileRepoSyncEnabled {
		if cfg.StorageBackend != "file" {
			return Config{}, fmt.Errorf("FILE_REPO_SYNC_ENABLED requires STORAGE_BACKEND=file")
		}
		if cfg.FileRepoSyncTarget == "" {
			return Config{}, fmt.Errorf("FILE_REPO_SYNC_TARGET is required when FILE_REPO_SYNC_ENABLED=true")
		}
	}
	if cfg.TurnstileEnabled && cfg.TurnstileSecretKey == "" {
		return Config{}, fmt.Errorf("TURNSTILE_SECRET_KEY is required when TURNSTILE_ENABLED=true")
	}
	if cfg.MaxBodyBytes <= 0 {
		return Config{}, fmt.Errorf("MAX_BODY_BYTES must be > 0")
	}
	if cfg.RateLimitReadRPS <= 0 || cfg.RateLimitReadBurst <= 0 {
		return Config{}, fmt.Errorf("RATE_LIMIT_READ_RPS and RATE_LIMIT_READ_BURST must be > 0")
	}
	if cfg.RateLimitWriteRPS <= 0 || cfg.RateLimitWriteBurst <= 0 {
		return Config{}, fmt.Errorf("RATE_LIMIT_WRITE_RPS and RATE_LIMIT_WRITE_BURST must be > 0")
	}
	if cfg.RateLimitStreamRPS <= 0 || cfg.RateLimitStreamBurst <= 0 {
		return Config{}, fmt.Errorf("RATE_LIMIT_STREAM_RPS and RATE_LIMIT_STREAM_BURST must be > 0")
	}
	if cfg.StreamRetryAfter <= 0 {
		return Config{}, fmt.Errorf("STREAM_RETRY_AFTER must be > 0")
	}
	if cfg.StreamDegradedTimeout <= 0 {
		return Config{}, fmt.Errorf("STREAM_DEGRADED_TIMEOUT must be > 0")
	}
	if cfg.StreamDegradedRetry <= 0 {
		return Config{}, fmt.Errorf("STREAM_DEGRADED_RETRY must be > 0")
	}
	if cfg.StreamAutoDisable429Count < 0 {
		return Config{}, fmt.Errorf("STREAM_AUTO_DISABLE_429_COUNT must be >= 0")
	}
	if cfg.StreamAutoDisable429Count > 0 {
		if cfg.StreamAutoDisable429Window <= 0 {
			return Config{}, fmt.Errorf("STREAM_AUTO_DISABLE_429_WINDOW must be > 0")
		}
		if cfg.StreamAutoDisableDuration <= 0 {
			return Config{}, fmt.Errorf("STREAM_AUTO_DISABLE_DURATION must be > 0")
		}
	}
	if cfg.RuntimeStreamShedInFlight < 0 {
		return Config{}, fmt.Errorf("RUNTIME_STREAM_SHED_INFLIGHT must be >= 0")
	}
	if cfg.RuntimeStreamShedRetry <= 0 {
		return Config{}, fmt.Errorf("RUNTIME_STREAM_SHED_RETRY must be > 0")
	}
	if cfg.LockIdempotencyTTL <= 0 {
		return Config{}, fmt.Errorf("LOCK_IDEMPOTENCY_TTL must be > 0")
	}
	if cfg.StreamSoftPerEvent < 0 || cfg.StreamSoftGlobal < 0 || cfg.StreamDegradedPerEvent < 0 || cfg.StreamDegradedGlobal < 0 || cfg.StreamMaxPerEvent < 0 || cfg.StreamMaxGlobal < 0 {
		return Config{}, fmt.Errorf("stream thresholds must be >= 0")
	}

	if err := validateCORSOrigins(cfg.CORSOrigins); err != nil {
		return Config{}, err
	}

	return cfg, nil
}

func getEnv(key string, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func getEnvInt(key string, fallback int) int {
	if v := os.Getenv(key); v != "" {
		n, err := strconv.Atoi(v)
		if err == nil {
			return n
		}
	}
	return fallback
}

func getEnvFloat(key string, fallback float64) float64 {
	if v := os.Getenv(key); v != "" {
		n, err := strconv.ParseFloat(v, 64)
		if err == nil {
			return n
		}
	}
	return fallback
}

func getEnvBool(key string, fallback bool) bool {
	v := strings.TrimSpace(strings.ToLower(os.Getenv(key)))
	if v == "" {
		return fallback
	}
	switch v {
	case "1", "true", "yes", "y", "on":
		return true
	case "0", "false", "no", "n", "off":
		return false
	default:
		return fallback
	}
}

func getEnvDuration(key string, fallback time.Duration) time.Duration {
	v := strings.TrimSpace(os.Getenv(key))
	if v == "" {
		return fallback
	}
	d, err := time.ParseDuration(v)
	if err != nil {
		return fallback
	}
	return d
}

func splitCSV(v string) []string {
	parts := strings.Split(v, ",")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		p = strings.TrimSpace(p)
		if p != "" {
			out = append(out, p)
		}
	}
	return out
}

func validateCORSOrigins(origins []string) error {
	for _, o := range origins {
		if o == "*" {
			return fmt.Errorf("CORS_ORIGINS must not contain wildcard '*'")
		}
		if strings.EqualFold(o, "null") {
			return fmt.Errorf("CORS_ORIGINS must not contain 'null'")
		}
		u, err := url.Parse(o)
		if err != nil || u.Scheme == "" || u.Host == "" {
			return fmt.Errorf("CORS_ORIGINS: invalid origin %q", o)
		}
		host := strings.Split(u.Host, ":")[0]
		if u.Scheme == "http" && host != "localhost" && host != "127.0.0.1" && host != "::1" {
			return fmt.Errorf("CORS_ORIGINS: non-localhost http origin %q is insecure; use https", o)
		}
	}
	return nil
}

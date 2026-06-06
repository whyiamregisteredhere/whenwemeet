package config

import (
	"strings"
	"testing"
)

func TestLoad_DefaultCORSOriginsCoverLocalDevHosts(t *testing.T) {
	t.Setenv("STORAGE_BACKEND", "file")
	t.Setenv("FILE_REPO_PATH", "data/events-store.json")
	t.Setenv("CORS_ORIGINS", "")

	cfg, err := Load()
	if err != nil {
		t.Fatalf("expected no error, got %v", err)
	}

	expected := map[string]bool{
		"http://localhost:5173": true,
		"http://127.0.0.1:5173": true,
		"http://localhost:4173": true,
		"http://127.0.0.1:4173": true,
	}

	if len(cfg.CORSOrigins) < len(expected) {
		t.Fatalf("expected at least %d default origins, got %d: %v", len(expected), len(cfg.CORSOrigins), cfg.CORSOrigins)
	}

	for _, origin := range cfg.CORSOrigins {
		delete(expected, origin)
	}
	if len(expected) > 0 {
		t.Fatalf("missing expected default CORS origins: %v", expected)
	}
}

func TestLoad_FileRepoSyncRequiresTarget(t *testing.T) {
	t.Setenv("STORAGE_BACKEND", "file")
	t.Setenv("FILE_REPO_PATH", "data/events-store.json")
	t.Setenv("FILE_REPO_SYNC_ENABLED", "true")
	t.Setenv("FILE_REPO_SYNC_TARGET", "")

	_, err := Load()
	if err == nil {
		t.Fatalf("expected error when FILE_REPO_SYNC_TARGET is empty")
	}
	if err.Error() != "FILE_REPO_SYNC_TARGET is required when FILE_REPO_SYNC_ENABLED=true" {
		t.Fatalf("unexpected error: %v", err)
	}
}

func TestLoad_FileRepoSyncRequiresFileBackend(t *testing.T) {
	t.Setenv("STORAGE_BACKEND", "postgres")
	t.Setenv("DATABASE_URL", "postgres://user:pass@localhost:5432/db?sslmode=disable")
	t.Setenv("FILE_REPO_SYNC_ENABLED", "true")
	t.Setenv("FILE_REPO_SYNC_TARGET", "file:///tmp/backups")

	_, err := Load()
	if err == nil {
		t.Fatalf("expected error when sync is enabled for postgres backend")
	}
	if err.Error() != "FILE_REPO_SYNC_ENABLED requires STORAGE_BACKEND=file" {
		t.Fatalf("unexpected error: %v", err)
	}
}

func TestLoad_FileRepoSyncConfigSuccess(t *testing.T) {
	t.Setenv("STORAGE_BACKEND", "file")
	t.Setenv("FILE_REPO_PATH", "data/events-store.json")
	t.Setenv("FILE_REPO_WAL_PATH", "data/events-store.wal")
	t.Setenv("FILE_REPO_SYNC_ENABLED", "true")
	t.Setenv("FILE_REPO_SYNC_TARGET", "file:///tmp/backups")
	t.Setenv("FILE_REPO_SNAPSHOT_SYNC_EVERY", "15m")
	t.Setenv("FILE_REPO_WAL_SYNC_EVERY", "2m")

	cfg, err := Load()
	if err != nil {
		t.Fatalf("expected no error, got %v", err)
	}
	if !cfg.FileRepoSyncEnabled {
		t.Fatalf("expected file sync enabled")
	}
	if cfg.FileRepoSyncTarget != "file:///tmp/backups" {
		t.Fatalf("unexpected target: %q", cfg.FileRepoSyncTarget)
	}
	if cfg.FileRepoSnapshotSyncEvery.String() != "15m0s" {
		t.Fatalf("unexpected snapshot interval: %s", cfg.FileRepoSnapshotSyncEvery)
	}
	if cfg.FileRepoWALSyncEvery.String() != "2m0s" {
		t.Fatalf("unexpected wal interval: %s", cfg.FileRepoWALSyncEvery)
	}
}

func TestLoad_RouteRateLimitDefaults(t *testing.T) {
	t.Setenv("STORAGE_BACKEND", "file")
	t.Setenv("FILE_REPO_PATH", "data/events-store.json")

	cfg, err := Load()
	if err != nil {
		t.Fatalf("expected no error, got %v", err)
	}
	if cfg.RateLimitReadRPS <= 0 || cfg.RateLimitReadBurst <= 0 {
		t.Fatalf("expected positive read limiter defaults, got rps=%f burst=%d", cfg.RateLimitReadRPS, cfg.RateLimitReadBurst)
	}
	if cfg.RateLimitWriteRPS <= 0 || cfg.RateLimitWriteBurst <= 0 {
		t.Fatalf("expected positive write limiter defaults, got rps=%f burst=%d", cfg.RateLimitWriteRPS, cfg.RateLimitWriteBurst)
	}
	if cfg.RateLimitStreamRPS <= 0 || cfg.RateLimitStreamBurst <= 0 {
		t.Fatalf("expected positive stream limiter defaults, got rps=%f burst=%d", cfg.RateLimitStreamRPS, cfg.RateLimitStreamBurst)
	}
	if cfg.FeedbackStorePath != "data/feedback.jsonl" {
		t.Fatalf("expected default feedback store path, got %q", cfg.FeedbackStorePath)
	}
	if !cfg.StreamLiveUpdatesEnabled {
		t.Fatalf("expected live updates enabled by default")
	}
	if cfg.StreamAutoDisable429Count <= 0 {
		t.Fatalf("expected positive auto-disable threshold by default, got %d", cfg.StreamAutoDisable429Count)
	}
	if cfg.RuntimeStreamShedInFlight <= 0 {
		t.Fatalf("expected positive runtime stream shed threshold by default, got %d", cfg.RuntimeStreamShedInFlight)
	}
	if cfg.RuntimeStreamShedRetry <= 0 {
		t.Fatalf("expected positive runtime stream shed retry, got %s", cfg.RuntimeStreamShedRetry)
	}
}

func TestLoad_RouteRateLimitEnvOverrides(t *testing.T) {
	t.Setenv("STORAGE_BACKEND", "file")
	t.Setenv("FILE_REPO_PATH", "data/events-store.json")
	t.Setenv("RATE_LIMIT_READ_RPS", "9")
	t.Setenv("RATE_LIMIT_READ_BURST", "90")
	t.Setenv("RATE_LIMIT_WRITE_RPS", "4")
	t.Setenv("RATE_LIMIT_WRITE_BURST", "40")
	t.Setenv("RATE_LIMIT_STREAM_RPS", "2")
	t.Setenv("RATE_LIMIT_STREAM_BURST", "20")

	cfg, err := Load()
	if err != nil {
		t.Fatalf("expected no error, got %v", err)
	}
	if cfg.RateLimitReadRPS != 9 || cfg.RateLimitReadBurst != 90 {
		t.Fatalf("unexpected read limiter values: rps=%f burst=%d", cfg.RateLimitReadRPS, cfg.RateLimitReadBurst)
	}
	if cfg.RateLimitWriteRPS != 4 || cfg.RateLimitWriteBurst != 40 {
		t.Fatalf("unexpected write limiter values: rps=%f burst=%d", cfg.RateLimitWriteRPS, cfg.RateLimitWriteBurst)
	}
	if cfg.RateLimitStreamRPS != 2 || cfg.RateLimitStreamBurst != 20 {
		t.Fatalf("unexpected stream limiter values: rps=%f burst=%d", cfg.RateLimitStreamRPS, cfg.RateLimitStreamBurst)
	}
}

func TestLoad_StreamAutoDisableConfigValidation(t *testing.T) {
	t.Setenv("STORAGE_BACKEND", "file")
	t.Setenv("FILE_REPO_PATH", "data/events-store.json")
	t.Setenv("STREAM_AUTO_DISABLE_429_COUNT", "10")
	t.Setenv("STREAM_AUTO_DISABLE_429_WINDOW", "0s")

	_, err := Load()
	if err == nil {
		t.Fatalf("expected validation error for zero STREAM_AUTO_DISABLE_429_WINDOW")
	}
	if err.Error() != "STREAM_AUTO_DISABLE_429_WINDOW must be > 0" {
		t.Fatalf("unexpected error: %v", err)
	}
}

func TestLoad_RuntimeStreamShedConfigValidation(t *testing.T) {
	t.Setenv("STORAGE_BACKEND", "file")
	t.Setenv("FILE_REPO_PATH", "data/events-store.json")
	t.Setenv("RUNTIME_STREAM_SHED_INFLIGHT", "-1")

	_, err := Load()
	if err == nil {
		t.Fatalf("expected validation error for negative RUNTIME_STREAM_SHED_INFLIGHT")
	}
	if err.Error() != "RUNTIME_STREAM_SHED_INFLIGHT must be >= 0" {
		t.Fatalf("unexpected error: %v", err)
	}
}

func TestLoad_CORSRejectsWildcard(t *testing.T) {
	t.Setenv("STORAGE_BACKEND", "file")
	t.Setenv("FILE_REPO_PATH", "data/events-store.json")
	t.Setenv("CORS_ORIGINS", "*")

	_, err := Load()
	if err == nil {
		t.Fatal("expected error for wildcard CORS origin")
	}
	if !strings.Contains(err.Error(), "wildcard") {
		t.Fatalf("unexpected error: %v", err)
	}
}

func TestLoad_CORSRejectsNull(t *testing.T) {
	t.Setenv("STORAGE_BACKEND", "file")
	t.Setenv("FILE_REPO_PATH", "data/events-store.json")
	t.Setenv("CORS_ORIGINS", "null")

	_, err := Load()
	if err == nil {
		t.Fatal("expected error for null CORS origin")
	}
	if !strings.Contains(err.Error(), "null") {
		t.Fatalf("unexpected error: %v", err)
	}
}

func TestLoad_CORSRejectsHTTPNonLocalhost(t *testing.T) {
	t.Setenv("STORAGE_BACKEND", "file")
	t.Setenv("FILE_REPO_PATH", "data/events-store.json")
	t.Setenv("CORS_ORIGINS", "http://example.com")

	_, err := Load()
	if err == nil {
		t.Fatal("expected error for non-localhost http CORS origin")
	}
	if !strings.Contains(err.Error(), "insecure") {
		t.Fatalf("unexpected error: %v", err)
	}
}

func TestLoad_CORSAcceptsHTTPS(t *testing.T) {
	t.Setenv("STORAGE_BACKEND", "file")
	t.Setenv("FILE_REPO_PATH", "data/events-store.json")
	t.Setenv("CORS_ORIGINS", "https://whenwemeet.app")

	_, err := Load()
	if err != nil {
		t.Fatalf("expected no error for https CORS origin, got %v", err)
	}
}

func TestLoad_BotInternalAPITokenLoads(t *testing.T) {
	t.Setenv("STORAGE_BACKEND", "file")
	t.Setenv("FILE_REPO_PATH", "data/events-store.json")
	t.Setenv("BOT_INTERNAL_API_TOKEN", "bot-secret")

	cfg, err := Load()
	if err != nil {
		t.Fatalf("expected no error, got %v", err)
	}
	if cfg.BotInternalAPIToken != "bot-secret" {
		t.Fatalf("unexpected bot token: %q", cfg.BotInternalAPIToken)
	}
}

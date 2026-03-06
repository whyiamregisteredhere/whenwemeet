package config

import (
	"fmt"
	"os"
	"strconv"
	"strings"
)

type Config struct {
	ServerPort        string
	StorageBackend    string
	DatabaseURL       string
	FileRepoPath      string
	FileRepoMaxEvents int
	CORSOrigins       []string
	TrustedProxies    []string
	RateLimitRPS      float64
	RateLimitBurst    int
	MaxBodyBytes      int64
}

func Load() (Config, error) {
	cfg := Config{
		ServerPort:        getEnv("SERVER_PORT", "8080"),
		StorageBackend:    strings.ToLower(strings.TrimSpace(getEnv("STORAGE_BACKEND", "postgres"))),
		DatabaseURL:       os.Getenv("DATABASE_URL"),
		FileRepoPath:      strings.TrimSpace(getEnv("FILE_REPO_PATH", "data/events-store.json")),
		FileRepoMaxEvents: getEnvInt("FILE_REPO_MAX_EVENTS", 1000),
		CORSOrigins:       splitCSV(getEnv("CORS_ORIGINS", "http://localhost:5173")),
		TrustedProxies:    splitCSV(getEnv("TRUSTED_PROXIES", "")),
		RateLimitRPS:      getEnvFloat("RATE_LIMIT_RPS", 5),
		RateLimitBurst:    getEnvInt("RATE_LIMIT_BURST", 20),
		MaxBodyBytes:      int64(getEnvInt("MAX_BODY_BYTES", 1048576)),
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
	if cfg.MaxBodyBytes <= 0 {
		return Config{}, fmt.Errorf("MAX_BODY_BYTES must be > 0")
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

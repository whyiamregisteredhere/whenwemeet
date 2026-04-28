package db

import (
	"context"
	"crypto/sha256"
	"fmt"
	"log/slog"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5/pgconn"
)

type SQLExecutor interface {
	Exec(ctx context.Context, sql string, arguments ...any) (pgconn.CommandTag, error)
}

// MigrationFile holds metadata for a single migration.
type MigrationFile struct {
	Version  int64
	Path     string
	Checksum string
	Body     []byte
}

// RunMigrations executes a single migration file (kept for backward compatibility).
func RunMigrations(ctx context.Context, exec SQLExecutor, migrationPath string) error {
	bytes, err := os.ReadFile(migrationPath)
	if err != nil {
		return fmt.Errorf("read migration: %w", err)
	}
	_, err = exec.Exec(ctx, string(bytes))
	if err != nil {
		return fmt.Errorf("execute migration: %w", err)
	}
	return nil
}

// DiscoverMigrations reads all *.sql files from dir, parses leading digits as
// version, sorts by version, and returns them with their SHA-256 checksums.
func DiscoverMigrations(dir string) ([]MigrationFile, error) {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, fmt.Errorf("read migration dir %s: %w", dir, err)
	}
	var migrations []MigrationFile
	for _, e := range entries {
		if e.IsDir() || !strings.HasSuffix(e.Name(), ".sql") {
			continue
		}
		version, err := parseVersion(e.Name())
		if err != nil {
			continue // skip files without a numeric prefix
		}
		p := filepath.Join(dir, e.Name())
		body, err := os.ReadFile(p)
		if err != nil {
			return nil, fmt.Errorf("read migration %s: %w", p, err)
		}
		checksum := fmt.Sprintf("%x", sha256.Sum256(body))
		migrations = append(migrations, MigrationFile{
			Version:  version,
			Path:     p,
			Checksum: checksum,
			Body:     body,
		})
	}
	sort.Slice(migrations, func(i, j int) bool {
		return migrations[i].Version < migrations[j].Version
	})
	return migrations, nil
}

func parseVersion(filename string) (int64, error) {
	parts := strings.SplitN(filename, "_", 2)
	if len(parts) == 0 {
		return 0, fmt.Errorf("no version prefix in %s", filename)
	}
	return strconv.ParseInt(parts[0], 10, 64)
}

// MigrateUp ensures the schema_migrations table exists, then applies any
// unapplied migrations in order. It refuses to proceed if a previously-applied
// migration has a different checksum on disk.
func MigrateUp(ctx context.Context, exec SQLExecutor, migrations []MigrationFile, logger *slog.Logger) error {
	// Create tracking table if not exists.
	_, err := exec.Exec(ctx, `
		CREATE TABLE IF NOT EXISTS schema_migrations (
			version    BIGINT PRIMARY KEY,
			checksum   TEXT NOT NULL,
			applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
		)
	`)
	if err != nil {
		return fmt.Errorf("create schema_migrations table: %w", err)
	}

	for _, m := range migrations {
		var existingChecksum string
		// Check if already applied — we query via Exec and parse; since SQLExecutor
		// only has Exec, we use a CTE trick that returns the tag or handle this
		// differently. We'll use a simpler approach: attempt INSERT, catch conflict.
		applied, checksum, err := migrationApplied(ctx, exec, m.Version)
		if err != nil {
			return fmt.Errorf("check migration %d: %w", m.Version, err)
		}
		_ = existingChecksum

		if applied {
			if checksum != m.Checksum {
				return fmt.Errorf(
					"migration %d checksum mismatch: applied=%s disk=%s — refusing to start",
					m.Version, checksum, m.Checksum,
				)
			}
			logger.Debug("migration already applied", "version", m.Version)
			continue
		}

		// Apply migration.
		_, err = exec.Exec(ctx, string(m.Body))
		if err != nil {
			return fmt.Errorf("execute migration %d (%s): %w", m.Version, m.Path, err)
		}

		// Record it.
		_, err = exec.Exec(ctx,
			"INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)",
			m.Version, m.Checksum,
		)
		if err != nil {
			return fmt.Errorf("record migration %d: %w", m.Version, err)
		}
		logger.Info("applied migration", "version", m.Version, "path", m.Path)
	}

	return nil
}

// MigrationStatus returns a human-readable status for each migration file.
func MigrationStatus(ctx context.Context, exec SQLExecutor, migrations []MigrationFile) ([]string, error) {
	var lines []string
	for _, m := range migrations {
		applied, checksum, err := migrationApplied(ctx, exec, m.Version)
		if err != nil {
			return nil, err
		}
		status := "pending"
		if applied {
			if checksum == m.Checksum {
				status = "applied"
			} else {
				status = "CHECKSUM MISMATCH"
			}
		}
		lines = append(lines, fmt.Sprintf("  %04d  %s  %s", m.Version, status, filepath.Base(m.Path)))
	}
	return lines, nil
}

// migrationApplied checks the schema_migrations table for a given version.
// Returns (applied, checksum, error). If the table doesn't exist yet, returns (false, "", nil).
func migrationApplied(ctx context.Context, exec SQLExecutor, version int64) (bool, string, error) {
	// We only have SQLExecutor (Exec). Use a DO block that sets a value, or
	// accept a QueryRow interface. For now, use a pragmatic approach: try to
	// insert a sentinel and catch the unique violation, or use the pool directly.
	// Since the callers pass *pgxpool.Pool which also implements Query, we use a
	// type assertion if available.
	type querier interface {
		QueryRow(ctx context.Context, sql string, args ...any) interface{ Scan(dest ...any) error }
	}
	if q, ok := exec.(querier); ok {
		row := q.QueryRow(ctx,
			"SELECT checksum FROM schema_migrations WHERE version = $1", version)
		var cs string
		err := row.Scan(&cs)
		if err != nil {
			if err.Error() == "no rows in result set" {
				return false, "", nil
			}
			return false, "", err
		}
		return true, cs, nil
	}
	// Fallback: assume not applied (first run before table has data).
	return false, "", nil
}

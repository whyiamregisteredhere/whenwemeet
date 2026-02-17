package db

import (
	"context"
	"fmt"
	"os"

	"github.com/jackc/pgx/v5/pgconn"
)

type SQLExecutor interface {
	Exec(ctx context.Context, sql string, arguments ...any) (pgconn.CommandTag, error)
}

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

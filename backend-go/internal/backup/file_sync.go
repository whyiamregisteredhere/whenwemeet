package backup

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

type FileRepoSyncConfig struct {
	Enabled       bool
	Target        string
	SnapshotEvery time.Duration
	WALEvery      time.Duration
}

func StartFileRepoSync(ctx context.Context, logger *slog.Logger, cfg FileRepoSyncConfig, statePath string, walPath string) {
	if !cfg.Enabled {
		return
	}
	target := strings.TrimSpace(cfg.Target)
	if target == "" {
		logger.Error("file repo sync disabled because target is empty")
		return
	}
	if cfg.SnapshotEvery <= 0 || cfg.WALEvery <= 0 {
		logger.Error("file repo sync disabled because intervals are invalid", "snapshot_every", cfg.SnapshotEvery.String(), "wal_every", cfg.WALEvery.String())
		return
	}

	logger.Info("file repo sync enabled", "target", target, "snapshot_every", cfg.SnapshotEvery.String(), "wal_every", cfg.WALEvery.String())
	go runSyncLoop(ctx, logger, cfg.SnapshotEvery, func(syncTime time.Time) error {
		return syncArtifact(ctx, target, "snapshots", "state", statePath, syncTime)
	})
	go runSyncLoop(ctx, logger, cfg.WALEvery, func(syncTime time.Time) error {
		info, err := os.Stat(walPath)
		if err != nil {
			if os.IsNotExist(err) {
				return nil
			}
			return fmt.Errorf("stat wal: %w", err)
		}
		if info.Size() == 0 {
			return nil
		}
		return syncArtifact(ctx, target, "wal", "wal", walPath, syncTime)
	})
}

func runSyncLoop(ctx context.Context, logger *slog.Logger, interval time.Duration, fn func(syncTime time.Time) error) {
	if err := fn(time.Now().UTC()); err != nil {
		logger.Error("file repo sync failed", "error", err)
	}
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case t := <-ticker.C:
			if err := fn(t.UTC()); err != nil {
				logger.Error("file repo sync failed", "error", err)
			}
		}
	}
}

func syncArtifact(ctx context.Context, target string, remoteDir string, prefix string, srcPath string, syncTime time.Time) error {
	info, err := os.Stat(srcPath)
	if err != nil {
		return fmt.Errorf("stat source %q: %w", srcPath, err)
	}
	if info.IsDir() {
		return fmt.Errorf("source %q must be a file", srcPath)
	}

	ext := filepath.Ext(srcPath)
	if ext == "" {
		ext = ".dat"
	}
	stamp := syncTime.UTC().Format("20060102T150405Z")
	archiveName := fmt.Sprintf("%s-%s%s", prefix, stamp, ext)
	latestName := fmt.Sprintf("%s-latest%s", prefix, ext)
	remoteArchive := joinRemote(target, remoteDir, archiveName)
	remoteLatest := joinRemote(target, remoteDir, latestName)

	if err := uploadFile(ctx, srcPath, remoteArchive); err != nil {
		return err
	}
	if err := uploadFile(ctx, srcPath, remoteLatest); err != nil {
		return err
	}
	return nil
}

func uploadFile(ctx context.Context, srcPath string, targetPath string) error {
	switch {
	case strings.HasPrefix(targetPath, "s3://"):
		return runUploadCommand(ctx, "aws", []string{"s3", "cp", srcPath, targetPath})
	case strings.HasPrefix(targetPath, "gs://"):
		return runUploadCommand(ctx, "gsutil", []string{"cp", srcPath, targetPath})
	default:
		localPath := targetPath
		if strings.HasPrefix(localPath, "file://") {
			localPath = strings.TrimPrefix(localPath, "file://")
			if localPath == "" {
				return fmt.Errorf("invalid file:// target path")
			}
		}
		return copyFile(srcPath, localPath)
	}
}

func runUploadCommand(ctx context.Context, name string, args []string) error {
	cmd := exec.CommandContext(ctx, name, args...)
	out, err := cmd.CombinedOutput()
	if err != nil {
		trimmed := strings.TrimSpace(string(out))
		if trimmed != "" {
			return fmt.Errorf("%s failed: %w (%s)", name, err, trimmed)
		}
		return fmt.Errorf("%s failed: %w", name, err)
	}
	return nil
}

func copyFile(srcPath string, dstPath string) error {
	if err := os.MkdirAll(filepath.Dir(dstPath), 0o755); err != nil {
		return fmt.Errorf("create destination directory: %w", err)
	}
	src, err := os.Open(srcPath)
	if err != nil {
		return fmt.Errorf("open source file: %w", err)
	}
	defer src.Close()

	tmpPath := dstPath + ".tmp"
	dst, err := os.Create(tmpPath)
	if err != nil {
		return fmt.Errorf("create destination temp file: %w", err)
	}
	if _, err := io.Copy(dst, src); err != nil {
		_ = dst.Close()
		return fmt.Errorf("copy file: %w", err)
	}
	if err := dst.Close(); err != nil {
		return fmt.Errorf("close destination temp file: %w", err)
	}
	if err := os.Rename(tmpPath, dstPath); err != nil {
		return fmt.Errorf("rename destination file: %w", err)
	}
	return nil
}

func joinRemote(base string, parts ...string) string {
	base = strings.TrimSpace(base)
	if strings.HasSuffix(base, "/") {
		base = strings.TrimSuffix(base, "/")
	}
	switch {
	case strings.HasPrefix(base, "s3://"), strings.HasPrefix(base, "gs://"), strings.HasPrefix(base, "file://"):
		out := base
		for _, part := range parts {
			out += "/" + strings.Trim(part, "/")
		}
		return out
	default:
		allParts := []string{base}
		allParts = append(allParts, parts...)
		return filepath.Join(allParts...)
	}
}

package repository

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
)

const defaultFeedbackStorePath = "data/feedback.jsonl"

type FeedbackEntry struct {
	SubmittedAt     string `json:"submitted_at"`
	Category        string `json:"category,omitempty"`
	Sentiment       string `json:"sentiment,omitempty"`
	Message         string `json:"message,omitempty"`
	SourceSurface   string `json:"source_surface"`
	SourceMoment    string `json:"source_moment"`
	EventSlug       string `json:"event_slug,omitempty"`
	IsOrganizerView bool   `json:"is_organizer_view"`
	Locale          string `json:"locale,omitempty"`
	Theme           string `json:"theme,omitempty"`
	ViewportClass   string `json:"viewport_class"`
	EventState      string `json:"event_state,omitempty"`
	UserAgent       string `json:"user_agent,omitempty"`
	ClientIP        string `json:"client_ip,omitempty"`
	RequestID       string `json:"request_id,omitempty"`
}

type FeedbackRepository interface {
	Append(ctx context.Context, entry FeedbackEntry) error
}

type FileFeedbackRepository struct {
	mu   sync.Mutex
	path string
}

func NewFileFeedbackRepo(path string) (*FileFeedbackRepository, error) {
	cleanPath := strings.TrimSpace(path)
	if cleanPath == "" {
		cleanPath = defaultFeedbackStorePath
	}
	if err := os.MkdirAll(filepath.Dir(cleanPath), 0o700); err != nil {
		return nil, fmt.Errorf("create feedback directory: %w", err)
	}
	return &FileFeedbackRepository{path: cleanPath}, nil
}

func (r *FileFeedbackRepository) Append(ctx context.Context, entry FeedbackEntry) error {
	if err := ctx.Err(); err != nil {
		return err
	}

	payload, err := json.Marshal(entry)
	if err != nil {
		return fmt.Errorf("encode feedback entry: %w", err)
	}
	payload = append(payload, '\n')

	r.mu.Lock()
	defer r.mu.Unlock()

	if err := os.MkdirAll(filepath.Dir(r.path), 0o700); err != nil {
		return fmt.Errorf("create feedback directory: %w", err)
	}
	f, err := os.OpenFile(r.path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		return fmt.Errorf("open feedback store: %w", err)
	}
	defer f.Close()

	if _, err := f.Write(payload); err != nil {
		return fmt.Errorf("append feedback entry: %w", err)
	}
	return nil
}

func (r *FileFeedbackRepository) Path() string {
	return r.path
}

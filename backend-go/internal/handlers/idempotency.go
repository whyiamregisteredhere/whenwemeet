package handlers

import (
	"strings"
	"sync"
	"time"
)

type idempotencyEntry struct {
	ready      chan struct{}
	statusCode int
	body       []byte
	expiresAt  time.Time
}

type idempotencyStore struct {
	mu      sync.Mutex
	ttl     time.Duration
	entries map[string]*idempotencyEntry
}

func newIdempotencyStore(ttl time.Duration) *idempotencyStore {
	if ttl <= 0 {
		ttl = 10 * time.Minute
	}
	return &idempotencyStore{
		ttl:     ttl,
		entries: map[string]*idempotencyEntry{},
	}
}

func (s *idempotencyStore) begin(key string) (*idempotencyEntry, bool) {
	normalizedKey := strings.TrimSpace(key)
	if normalizedKey == "" {
		return nil, false
	}
	now := time.Now().UTC()
	s.mu.Lock()
	defer s.mu.Unlock()
	for k, entry := range s.entries {
		if now.After(entry.expiresAt) {
			delete(s.entries, k)
		}
	}
	if existing, ok := s.entries[normalizedKey]; ok {
		return existing, false
	}
	entry := &idempotencyEntry{
		ready:     make(chan struct{}),
		expiresAt: now.Add(s.ttl),
	}
	s.entries[normalizedKey] = entry
	return entry, true
}

func (s *idempotencyStore) complete(key string, statusCode int, body []byte) {
	normalizedKey := strings.TrimSpace(key)
	if normalizedKey == "" {
		return
	}
	s.mu.Lock()
	entry, ok := s.entries[normalizedKey]
	if ok {
		entry.statusCode = statusCode
		entry.body = append([]byte(nil), body...)
		entry.expiresAt = time.Now().UTC().Add(s.ttl)
		close(entry.ready)
	}
	s.mu.Unlock()
}

func (s *idempotencyStore) abort(key string) {
	normalizedKey := strings.TrimSpace(key)
	if normalizedKey == "" {
		return
	}
	s.mu.Lock()
	entry, ok := s.entries[normalizedKey]
	if ok {
		close(entry.ready)
		delete(s.entries, normalizedKey)
	}
	s.mu.Unlock()
}

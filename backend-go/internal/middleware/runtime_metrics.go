package middleware

import (
	"sort"
	"sync"
	"sync/atomic"
	"time"

	"github.com/gin-gonic/gin"
)

type RuntimeMetricsOptions struct {
	StreamShedInFlightThreshold int
}

type RuntimeIssue struct {
	WhenUTC  string `json:"when_utc"`
	Method   string `json:"method"`
	Path     string `json:"path"`
	Status   int    `json:"status"`
	Duration int    `json:"duration_ms"`
}

type RuntimePathStats struct {
	Path         string `json:"path"`
	Count        uint64 `json:"count"`
	Status4xx    uint64 `json:"status_4xx"`
	Status5xx    uint64 `json:"status_5xx"`
	AvgLatencyMS int    `json:"avg_latency_ms"`
}

type RuntimeMetricsSnapshot struct {
	InFlight       int64              `json:"in_flight"`
	PeakInFlight   int64              `json:"peak_in_flight"`
	TotalRequests  uint64             `json:"total_requests"`
	Total4xx       uint64             `json:"total_4xx"`
	Total5xx       uint64             `json:"total_5xx"`
	StreamShedMode bool               `json:"stream_shed_mode"`
	TopPaths       []RuntimePathStats `json:"top_paths"`
	Last5xx        []RuntimeIssue     `json:"last_5xx"`
}

type pathAgg struct {
	Count        uint64
	Status4xx    uint64
	Status5xx    uint64
	TotalLatency uint64
}

type RuntimeMetrics struct {
	inFlight     atomic.Int64
	peakInFlight atomic.Int64
	totalReq     atomic.Uint64
	total4xx     atomic.Uint64
	total5xx     atomic.Uint64

	mu          sync.Mutex
	perPath     map[string]*pathAgg
	last5xx     []RuntimeIssue
	last5xxHead int
	last5xxSize int

	streamShedInFlightThreshold int
}

func NewRuntimeMetrics(opts RuntimeMetricsOptions) *RuntimeMetrics {
	return &RuntimeMetrics{
		perPath:                     make(map[string]*pathAgg),
		last5xx:                     make([]RuntimeIssue, 64),
		streamShedInFlightThreshold: opts.StreamShedInFlightThreshold,
	}
}

func (m *RuntimeMetrics) Middleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		inFlightNow := m.inFlight.Add(1)
		m.bumpPeak(inFlightNow)
		started := time.Now()
		defer func() {
			duration := time.Since(started)
			status := c.Writer.Status()
			path := c.FullPath()
			if path == "" {
				path = c.Request.URL.Path
			}
			m.observe(path, c.Request.Method, status, duration)
			m.inFlight.Add(-1)
		}()
		c.Next()
	}
}

func (m *RuntimeMetrics) ShouldShedStream() bool {
	threshold := m.streamShedInFlightThreshold
	if threshold <= 0 {
		return false
	}
	return m.inFlight.Load() >= int64(threshold)
}

func (m *RuntimeMetrics) Snapshot() RuntimeMetricsSnapshot {
	snapshot := RuntimeMetricsSnapshot{
		InFlight:       m.inFlight.Load(),
		PeakInFlight:   m.peakInFlight.Load(),
		TotalRequests:  m.totalReq.Load(),
		Total4xx:       m.total4xx.Load(),
		Total5xx:       m.total5xx.Load(),
		StreamShedMode: m.ShouldShedStream(),
	}

	m.mu.Lock()
	defer m.mu.Unlock()

	paths := make([]RuntimePathStats, 0, len(m.perPath))
	for path, agg := range m.perPath {
		avg := 0
		if agg.Count > 0 {
			avg = int(agg.TotalLatency / agg.Count)
		}
		paths = append(paths, RuntimePathStats{
			Path:         path,
			Count:        agg.Count,
			Status4xx:    agg.Status4xx,
			Status5xx:    agg.Status5xx,
			AvgLatencyMS: avg,
		})
	}
	sort.Slice(paths, func(i, j int) bool {
		if paths[i].Count == paths[j].Count {
			return paths[i].Path < paths[j].Path
		}
		return paths[i].Count > paths[j].Count
	})
	if len(paths) > 10 {
		paths = paths[:10]
	}
	snapshot.TopPaths = paths

	if m.last5xxSize > 0 {
		out := make([]RuntimeIssue, 0, m.last5xxSize)
		for i := 0; i < m.last5xxSize; i++ {
			idx := (m.last5xxHead - 1 - i + len(m.last5xx)) % len(m.last5xx)
			out = append(out, m.last5xx[idx])
		}
		snapshot.Last5xx = out
	}

	return snapshot
}

func (m *RuntimeMetrics) observe(path, method string, status int, duration time.Duration) {
	m.totalReq.Add(1)
	if status >= 400 && status < 500 {
		m.total4xx.Add(1)
	}
	if status >= 500 {
		m.total5xx.Add(1)
	}

	durationMs := uint64(duration / time.Millisecond)

	m.mu.Lock()
	defer m.mu.Unlock()
	agg := m.perPath[path]
	if agg == nil {
		agg = &pathAgg{}
		m.perPath[path] = agg
	}
	agg.Count++
	agg.TotalLatency += durationMs
	if status >= 400 && status < 500 {
		agg.Status4xx++
	}
	if status >= 500 {
		agg.Status5xx++
		m.record5xxLocked(RuntimeIssue{
			WhenUTC:  time.Now().UTC().Format(time.RFC3339Nano),
			Method:   method,
			Path:     path,
			Status:   status,
			Duration: int(durationMs),
		})
	}
}

func (m *RuntimeMetrics) record5xxLocked(issue RuntimeIssue) {
	if len(m.last5xx) == 0 {
		return
	}
	m.last5xx[m.last5xxHead] = issue
	m.last5xxHead = (m.last5xxHead + 1) % len(m.last5xx)
	if m.last5xxSize < len(m.last5xx) {
		m.last5xxSize++
	}
}

func (m *RuntimeMetrics) bumpPeak(current int64) {
	for {
		peak := m.peakInFlight.Load()
		if current <= peak {
			return
		}
		if m.peakInFlight.CompareAndSwap(peak, current) {
			return
		}
	}
}

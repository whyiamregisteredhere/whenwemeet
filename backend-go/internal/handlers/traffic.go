package handlers

import (
	"hash/fnv"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
)

const (
	defaultAdsMinUniqueVisitors30d = 100000
	trafficRollingWindowDays       = 30
)

type trafficGateStore struct {
	mu    sync.Mutex
	byID  map[string]time.Time
	nowFn func() time.Time
}

func newTrafficGateStore() *trafficGateStore {
	return &trafficGateStore{
		byID: map[string]time.Time{},
		nowFn: func() time.Time {
			return time.Now().UTC()
		},
	}
}

func (s *trafficGateStore) record(visitorID string) {
	trimmed := strings.TrimSpace(visitorID)
	if trimmed == "" {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.byID[trimmed] = s.nowFn()
}

func (s *trafficGateStore) rolling30dUniqueVisitors() int {
	cutoff := s.nowFn().AddDate(0, 0, -trafficRollingWindowDays)
	s.mu.Lock()
	defer s.mu.Unlock()

	active := 0
	for visitorID, seenAt := range s.byID {
		if seenAt.Before(cutoff) {
			delete(s.byID, visitorID)
			continue
		}
		active++
	}
	return active
}

func parseIntEnv(name string) (int, bool) {
	raw := strings.TrimSpace(os.Getenv(name))
	if raw == "" {
		return 0, false
	}
	value, err := strconv.Atoi(raw)
	if err != nil {
		return 0, false
	}
	return value, true
}

func adsMinUniqueVisitors30d() int {
	if value, ok := parseIntEnv("ADS_MIN_UNIQUE_VISITORS_30D"); ok && value > 0 {
		return value
	}
	return defaultAdsMinUniqueVisitors30d
}

func (s *trafficGateStore) rollingUniqueVisitorsOverride() (int, bool) {
	value, ok := parseIntEnv("TRAFFIC_ROLLING_30D_UNIQUE_VISITORS")
	if !ok || value < 0 {
		return 0, false
	}
	return value, true
}

func visitorIDFromRequest(c *gin.Context) string {
	if fromHeader := strings.TrimSpace(c.GetHeader("X-Visitor-Id")); fromHeader != "" {
		return fromHeader
	}
	ip := strings.TrimSpace(c.ClientIP())
	userAgent := strings.TrimSpace(c.Request.UserAgent())
	if ip == "" && userAgent == "" {
		return ""
	}
	return ip + "|" + userAgent
}

func pricingExperimentVariant(visitorID string) string {
	hasher := fnv.New32a()
	if _, err := hasher.Write([]byte(visitorID)); err != nil {
		return "control"
	}
	if hasher.Sum32()%2 == 0 {
		return "control"
	}
	return "founder_plus"
}

func (h *Handler) trafficTrackingMiddleware(c *gin.Context) {
	if h.traffic != nil {
		h.traffic.record(visitorIDFromRequest(c))
	}
	c.Next()
}

func (h *Handler) getRollingTraffic30d(c *gin.Context) {
	rollingCount := 0
	if h.traffic != nil {
		rollingCount = h.traffic.rolling30dUniqueVisitors()
		if overrideValue, ok := h.traffic.rollingUniqueVisitorsOverride(); ok {
			rollingCount = overrideValue
		}
	}
	threshold := adsMinUniqueVisitors30d()
	adsEnabled := rollingCount >= threshold
	variant := pricingExperimentVariant(visitorIDFromRequest(c))

	c.JSON(http.StatusOK, gin.H{
		"rolling_30d_unique_visitors": rollingCount,
		"ads_min_unique_visitors_30d": threshold,
		"ads_enabled":                 adsEnabled,
		"pricing_experiment_variant":  variant,
		"as_of":                       time.Now().UTC().Format(time.RFC3339),
	})
}

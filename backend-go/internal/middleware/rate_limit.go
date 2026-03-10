package middleware

import (
	"net"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"golang.org/x/time/rate"
)

type clientLimiter struct {
	limiter  *rate.Limiter
	lastSeen time.Time
}

type limiterBucket string

const (
	limiterBucketRead   limiterBucket = "read"
	limiterBucketWrite  limiterBucket = "write"
	limiterBucketStream limiterBucket = "stream"
)

type limiterProfile struct {
	rps   rate.Limit
	burst int
}

type RateLimiterOptions struct {
	ReadRPS     float64
	ReadBurst   int
	WriteRPS    float64
	WriteBurst  int
	StreamRPS   float64
	StreamBurst int
	TTL         time.Duration
}

type RateLimiter struct {
	mu      sync.Mutex
	clients map[string]*clientLimiter
	profiles map[limiterBucket]limiterProfile
	ttl     time.Duration
}

func NewRateLimiter(rps float64, burst int) *RateLimiter {
	return NewRateLimiterWithOptions(RateLimiterOptions{
		ReadRPS:     rps,
		ReadBurst:   burst,
		WriteRPS:    rps,
		WriteBurst:  burst,
		StreamRPS:   rps,
		StreamBurst: burst,
	})
}

func NewRateLimiterWithOptions(opts RateLimiterOptions) *RateLimiter {
	if opts.ReadRPS <= 0 {
		opts.ReadRPS = 5
	}
	if opts.ReadBurst <= 0 {
		opts.ReadBurst = 20
	}
	if opts.WriteRPS <= 0 {
		opts.WriteRPS = opts.ReadRPS
	}
	if opts.WriteBurst <= 0 {
		opts.WriteBurst = opts.ReadBurst
	}
	if opts.StreamRPS <= 0 {
		opts.StreamRPS = opts.ReadRPS
	}
	if opts.StreamBurst <= 0 {
		opts.StreamBurst = opts.ReadBurst
	}
	if opts.TTL <= 0 {
		opts.TTL = 10 * time.Minute
	}

	rl := &RateLimiter{
		clients: make(map[string]*clientLimiter),
		profiles: map[limiterBucket]limiterProfile{
			limiterBucketRead: {
				rps:   rate.Limit(opts.ReadRPS),
				burst: opts.ReadBurst,
			},
			limiterBucketWrite: {
				rps:   rate.Limit(opts.WriteRPS),
				burst: opts.WriteBurst,
			},
			limiterBucketStream: {
				rps:   rate.Limit(opts.StreamRPS),
				burst: opts.StreamBurst,
			},
		},
		ttl: opts.TTL,
	}
	go rl.cleanupLoop()
	return rl
}

func (rl *RateLimiter) Middleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		if c.Request.Method == http.MethodOptions {
			c.Next()
			return
		}
		ip := clientIP(c.ClientIP())
		bucket := classifyRateLimitBucket(c.Request.Method, c.Request.URL.Path)
		limiter := rl.getLimiter(ip, bucket)
		if !limiter.Allow() {
			c.Header("Retry-After", "1")
			c.JSON(429, gin.H{"error": "rate limit exceeded"})
			c.Abort()
			return
		}
		c.Next()
	}
}

func classifyRateLimitBucket(method string, path string) limiterBucket {
	if method == http.MethodGet && (strings.HasSuffix(path, "/stream") || strings.HasSuffix(path, "/long-poll")) {
		return limiterBucketStream
	}
	switch method {
	case http.MethodPost, http.MethodPut, http.MethodPatch, http.MethodDelete:
		return limiterBucketWrite
	default:
		return limiterBucketRead
	}
}

func (rl *RateLimiter) getLimiter(ip string, bucket limiterBucket) *rate.Limiter {
	now := time.Now()
	key := ip + "|" + string(bucket)
	rl.mu.Lock()
	defer rl.mu.Unlock()

	cl, ok := rl.clients[key]
	if !ok {
		profile, ok := rl.profiles[bucket]
		if !ok {
			profile = rl.profiles[limiterBucketRead]
		}
		cl = &clientLimiter{
			limiter:  rate.NewLimiter(profile.rps, profile.burst),
			lastSeen: now,
		}
		rl.clients[key] = cl
		return cl.limiter
	}
	cl.lastSeen = now
	return cl.limiter
}

func (rl *RateLimiter) cleanupLoop() {
	ticker := time.NewTicker(5 * time.Minute)
	defer ticker.Stop()
	for range ticker.C {
		cutoff := time.Now().Add(-rl.ttl)
		rl.mu.Lock()
		for ip, cl := range rl.clients {
			if cl.lastSeen.Before(cutoff) {
				delete(rl.clients, ip)
			}
		}
		rl.mu.Unlock()
	}
}

func clientIP(raw string) string {
	if strings.HasPrefix(raw, "::ffff:") {
		raw = strings.TrimPrefix(raw, "::ffff:")
	}
	if ip := net.ParseIP(raw); ip != nil {
		return ip.String()
	}
	return raw
}

package middleware

import (
	"crypto/rand"
	"encoding/binary"
	"fmt"
	"time"

	"github.com/gin-gonic/gin"
)

// RequestID ensures every request has an X-Request-Id header.
// If the incoming request already carries one it is kept; otherwise a new
// time-sortable ID is generated (millisecond timestamp + 8 random hex chars).
func RequestID() gin.HandlerFunc {
	return func(c *gin.Context) {
		id := c.GetHeader("X-Request-Id")
		if id == "" {
			id = generateRequestID()
			c.Request.Header.Set("X-Request-Id", id)
		}
		c.Header("X-Request-Id", id)
		c.Next()
	}
}

func generateRequestID() string {
	ms := time.Now().UnixMilli()
	var buf [4]byte
	rand.Read(buf[:])
	suffix := binary.BigEndian.Uint32(buf[:])
	return fmt.Sprintf("%x-%08x", ms, suffix)
}

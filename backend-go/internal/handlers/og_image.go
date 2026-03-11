package handlers

import (
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"net/http"
	"strings"
	"time"

	"commontime-go/internal/repository"
	"commontime-go/internal/service"

	"github.com/gin-gonic/gin"
	"golang.org/x/image/font"
	"golang.org/x/image/font/basicfont"
	"golang.org/x/image/math/fixed"
)

func (h *Handler) ogEventImage(c *gin.Context) {
	slug := strings.TrimSpace(strings.TrimSuffix(c.Param("slug"), ".png"))
	if slug == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid slug"})
		return
	}

	view, err := h.svc.GetEvent(c.Request.Context(), slug, "", "", "", "expanded")
	if err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			c.JSON(http.StatusNotFound, gin.H{"error": "not found"})
			return
		}
		c.JSON(http.StatusInternalServerError, gin.H{"error": "internal error"})
		return
	}

	img := buildOGImage(view)
	c.Header("Content-Type", "image/png")
	c.Header("Cache-Control", "public, max-age=300, s-maxage=86400, stale-while-revalidate=600")
	c.Status(http.StatusOK)
	_ = png.Encode(c.Writer, img)
}

func buildOGImage(view service.EventView) image.Image {
	const (
		width  = 1200
		height = 630
	)
	img := image.NewRGBA(image.Rect(0, 0, width, height))

	// background
	draw.Draw(img, image.Rect(0, 0, width, height), &image.Uniform{C: color.RGBA{238, 252, 245, 255}}, image.Point{}, draw.Src)
	draw.Draw(img, image.Rect(24, 24, width-24, height-24), &image.Uniform{C: color.RGBA{255, 255, 255, 255}}, image.Point{}, draw.Src)

	title := strings.TrimSpace(view.Event.Title)
	if title == "" {
		title = "whenwemeet.io"
	}
	title = truncateForOG(title, 80)

	modeLabel := "One-time"
	if view.Event.EventType == "recurring" {
		modeLabel = "Recurring"
	}
	statusLabel := "Open"
	if view.Event.IsLocked {
		statusLabel = "Final answer ready"
	}
	statsLine := fmt.Sprintf("%s | %s | %d responses | %d slots",
		modeLabel,
		statusLabel,
		len(view.Participants),
		len(view.EventSlots),
	)
	bestSlotLine := bestSlotSummary(view)
	if view.Event.IsLocked {
		bestSlotLine = "Final answer: " + finalizedSlotSummary(view)
	}
	dateLine := formatDateRange(view.Event.StartDate, view.Event.EndDate)

	drawText(img, 64, 110, 2, color.RGBA{15, 23, 42, 255}, title)
	drawText(img, 64, 170, 1, color.RGBA{30, 64, 175, 255}, statsLine)
	drawText(img, 64, 205, 1, color.RGBA{15, 118, 110, 255}, bestSlotLine)
	drawText(img, 64, 235, 1, color.RGBA{71, 85, 105, 255}, dateLine)
	drawText(img, 64, 265, 1, color.RGBA{2, 132, 199, 255}, "No sign-up required. Share one link and collect votes.")

	drawHeatPreview(img, view, image.Rect(64, 280, width-64, 520))
	drawText(img, 64, 570, 1, color.RGBA{2, 132, 199, 255}, "whenwemeet.io")

	return img
}

func drawText(img *image.RGBA, x, y int, scale int, clr color.Color, value string) {
	if scale < 1 {
		scale = 1
	}
	face := basicfont.Face7x13
	for i := 0; i < scale; i++ {
		for j := 0; j < scale; j++ {
			d := &font.Drawer{
				Dst:  img,
				Src:  image.NewUniform(clr),
				Face: face,
				Dot:  fixed.P(x+i, y+j),
			}
			d.DrawString(value)
		}
	}
}

func drawHeatPreview(img *image.RGBA, view service.EventView, bounds image.Rectangle) {
	draw.Draw(img, bounds, &image.Uniform{C: color.RGBA{241, 245, 249, 255}}, image.Point{}, draw.Src)
	if len(view.EventSlots) == 0 {
		drawText(img, bounds.Min.X+8, bounds.Min.Y+24, 1, color.RGBA{100, 116, 139, 255}, "No slots")
		return
	}

	countBySlot := make(map[string]int, len(view.Heatmap))
	maxCount := 0
	for _, slot := range view.Heatmap {
		countBySlot[slot.SlotStartUTC] = slot.Count
		if slot.Count > maxCount {
			maxCount = slot.Count
		}
	}
	if maxCount == 0 {
		maxCount = 1
	}

	barCount := len(view.EventSlots)
	if barCount > 40 {
		barCount = 40
	}
	barWidth := (bounds.Dx() - 16) / barCount
	if barWidth < 6 {
		barWidth = 6
	}

	for i := 0; i < barCount; i++ {
		slot := view.EventSlots[i]
		count := countBySlot[slot.SlotStartUTC]
		ratio := float64(count) / float64(maxCount)
		barHeight := int(ratio * float64(bounds.Dy()-24))
		if barHeight < 4 {
			barHeight = 4
		}

		x0 := bounds.Min.X + 8 + i*barWidth
		x1 := x0 + barWidth - 2
		y1 := bounds.Max.Y - 8
		y0 := y1 - barHeight
		if x1 > bounds.Max.X-8 {
			x1 = bounds.Max.X - 8
		}
		if y0 < bounds.Min.Y+8 {
			y0 = bounds.Min.Y + 8
		}

		fill := color.RGBA{
			R: uint8(16 + int(30*ratio)),
			G: uint8(124 + int(70*ratio)),
			B: uint8(80 + int(30*ratio)),
			A: 255,
		}
		draw.Draw(img, image.Rect(x0, y0, x1, y1), &image.Uniform{C: fill}, image.Point{}, draw.Src)
	}
}

func truncateForOG(value string, max int) string {
	if max <= 3 || len(value) <= max {
		return value
	}
	return strings.TrimSpace(value[:max-3]) + "..."
}

func formatDateRange(startDate string, endDate string) string {
	start, startErr := time.Parse("2006-01-02", startDate)
	end, endErr := time.Parse("2006-01-02", endDate)
	if startErr != nil || endErr != nil {
		return "Date range unavailable"
	}
	return fmt.Sprintf("%s to %s", start.Format("Jan 2, 2006"), end.Format("Jan 2, 2006"))
}

func bestSlotSummary(view service.EventView) string {
	if len(view.Heatmap) == 0 {
		return "No responses yet. Be the first to vote."
	}

	bestCount := -1
	bestStart := ""
	for _, row := range view.Heatmap {
		if row.Count > bestCount {
			bestCount = row.Count
			bestStart = row.SlotStartUTC
		}
	}
	if bestCount <= 0 || bestStart == "" {
		return "No responses yet. Be the first to vote."
	}

	displayTime := bestStart
	if parsed, err := time.Parse(time.RFC3339, bestStart); err == nil {
		loc := time.UTC
		if tz := strings.TrimSpace(view.Event.EventTimezone); tz != "" {
			if loaded, loadErr := time.LoadLocation(tz); loadErr == nil {
				loc = loaded
			}
		}
		displayTime = parsed.In(loc).Format("Mon Jan 2 15:04")
	}
	return fmt.Sprintf("Top slot: %s (%d can make)", displayTime, bestCount)
}

func finalizedSlotSummary(view service.EventView) string {
	lockedStarts := view.Event.LockedSlotStartUTCList
	if len(lockedStarts) == 0 && view.Event.LockedSlotStartUTC != nil && strings.TrimSpace(*view.Event.LockedSlotStartUTC) != "" {
		lockedStarts = []string{*view.Event.LockedSlotStartUTC}
	}
	if len(lockedStarts) == 0 {
		return "No final time selected"
	}
	first := formatOGSlotRange(lockedStarts[0], view.Event.SlotDurationMins, view.Event.EventTimezone)
	if len(lockedStarts) == 1 {
		return first
	}
	return fmt.Sprintf("%s +%d more", first, len(lockedStarts)-1)
}

func formatOGSlotRange(slotStartUTC string, durationMins int, timezone string) string {
	start, err := time.Parse(time.RFC3339, slotStartUTC)
	if err != nil {
		return slotStartUTC
	}
	loc := time.UTC
	if trimmed := strings.TrimSpace(timezone); trimmed != "" {
		if loaded, loadErr := time.LoadLocation(trimmed); loadErr == nil {
			loc = loaded
		}
	}
	end := start.Add(time.Duration(durationMins) * time.Minute)
	return fmt.Sprintf("%s %s-%s", start.In(loc).Format("Mon Jan 2"), start.In(loc).Format("15:04"), end.In(loc).Format("15:04"))
}

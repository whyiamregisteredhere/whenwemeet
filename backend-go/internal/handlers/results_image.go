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

	"commontime-go/internal/repository"
	"commontime-go/internal/service"

	"github.com/gin-gonic/gin"
)

func (h *Handler) resultsImage(c *gin.Context) {
	slug := strings.TrimSpace(c.Param("slug"))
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

	img := buildResultsImage(view)
	c.Header("Content-Type", "image/png")
	c.Header("Cache-Control", "public, max-age=60, s-maxage=600, stale-while-revalidate=300")
	c.Status(http.StatusOK)
	_ = png.Encode(c.Writer, img)
}

func buildResultsImage(view service.EventView) image.Image {
	const (
		width  = 1200
		height = 630
	)
	img := image.NewRGBA(image.Rect(0, 0, width, height))

	bg := color.RGBA{248, 250, 252, 255}
	cardBorder := color.RGBA{226, 232, 240, 255}
	cardFill := color.RGBA{255, 255, 255, 255}
	accent := color.RGBA{16, 185, 129, 255}
	if !view.Event.IsLocked {
		accent = color.RGBA{2, 132, 199, 255}
	}

	draw.Draw(img, image.Rect(0, 0, width, height), &image.Uniform{C: bg}, image.Point{}, draw.Src)
	cardRect := image.Rect(40, 40, width-40, height-40)
	draw.Draw(img, cardRect, &image.Uniform{C: cardBorder}, image.Point{}, draw.Src)
	draw.Draw(img, insetRect(cardRect, 2), &image.Uniform{C: cardFill}, image.Point{}, draw.Src)
	draw.Draw(img, image.Rect(cardRect.Min.X, cardRect.Min.Y, cardRect.Max.X, cardRect.Min.Y+6), &image.Uniform{C: accent}, image.Point{}, draw.Src)

	title := strings.TrimSpace(view.Event.Title)
	if title == "" {
		if view.Event.IsLocked {
			title = "Final answer"
		} else {
			title = "Results"
		}
	}
	title = truncateForOG(title, 52)

	maxOverlap := 0
	for _, slot := range view.Heatmap {
		if slot.Count > maxOverlap {
			maxOverlap = slot.Count
		}
	}

	statusLine, summaryLine, chartLabel := resultsImageLines(view, maxOverlap)
	zoneLabel := strings.TrimSpace(view.Event.EventTimezone)
	if zoneLabel == "" {
		zoneLabel = "UTC"
	}
	statsLine := fmt.Sprintf("%d responses • %s", len(view.Participants), zoneLabel)

	drawText(img, 80, 110, 1, accent, statusLine)
	drawText(img, 80, 170, 3, color.RGBA{15, 23, 42, 255}, title)
	drawText(img, 80, 230, 1, color.RGBA{71, 85, 105, 255}, formatDateRange(view.Event.StartDate, view.Event.EndDate))
	drawText(img, 80, 265, 1, color.RGBA{15, 23, 42, 255}, summaryLine)
	drawText(img, 80, 295, 1, color.RGBA{100, 116, 139, 255}, statsLine)
	drawText(img, 80, 325, 1, color.RGBA{2, 132, 199, 255}, chartLabel)

	drawHeatPreview(img, view, image.Rect(80, 340, width-80, 560))
	drawText(img, 80, 590, 1, color.RGBA{2, 132, 199, 255}, "whenwemeet.io")

	return img
}

func resultsImageLines(view service.EventView, maxOverlap int) (statusLine string, summaryLine string, chartLabel string) {
	if view.Event.IsLocked {
		statusLine = "FINAL ANSWER"
		summaryLine = lockedSummary(view)
		chartLabel = "Availability snapshot"
		return
	}

	statusLine = "VOTING OPEN"
	summaryLine = bestSlotSummary(view)
	if maxOverlap > 0 {
		chartLabel = fmt.Sprintf("Heatmap • max overlap %d", maxOverlap)
	} else {
		chartLabel = "Heatmap"
	}
	return
}

func participationBucket(participants int) string {
	if participants >= 1 {
		return "High"
	}
	return "Low"
}

func lockedSummary(view service.EventView) string {
	lockedStarts := view.Event.LockedSlotStartUTCList
	if len(lockedStarts) == 0 && view.Event.LockedSlotStartUTC != nil {
		lockedStarts = []string{*view.Event.LockedSlotStartUTC}
	}
	if len(lockedStarts) == 0 {
		if view.Event.IsLocked {
			return "Finalized without selecting a final slot"
		}
		return "No final slot selected yet"
	}

	first := lockedStarts[0]
	firstLabel := formatOGSlotRange(first, view.Event.SlotDurationMins, view.Event.EventTimezone)
	if len(lockedStarts) == 1 {
		return "Final time: " + firstLabel
	}
	return fmt.Sprintf("Final times: %s (+%d more)", firstLabel, len(lockedStarts)-1)
}

func insetRect(rect image.Rectangle, inset int) image.Rectangle {
	return image.Rect(rect.Min.X+inset, rect.Min.Y+inset, rect.Max.X-inset, rect.Max.Y-inset)
}

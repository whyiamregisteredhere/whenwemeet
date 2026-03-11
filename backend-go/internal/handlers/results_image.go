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

	draw.Draw(img, image.Rect(0, 0, width, height), &image.Uniform{C: color.RGBA{236, 253, 245, 255}}, image.Point{}, draw.Src)
	draw.Draw(img, image.Rect(24, 24, width-24, height-24), &image.Uniform{C: color.RGBA{255, 255, 255, 255}}, image.Point{}, draw.Src)

	title := strings.TrimSpace(view.Event.Title)
	if title == "" {
		if view.Event.IsLocked {
			title = "whenwemeet.io final answer"
		} else {
			title = "whenwemeet.io results"
		}
	}
	title = truncateForOG(title, 80)

	maxOverlap := 0
	for _, slot := range view.Heatmap {
		if slot.Count > maxOverlap {
			maxOverlap = slot.Count
		}
	}

	statusLine, subtitleLine, summaryLine, chartLabel := resultsImageLines(view, maxOverlap)

	drawText(img, 64, 110, 2, color.RGBA{15, 23, 42, 255}, title)
	drawText(img, 64, 170, 1, color.RGBA{14, 116, 144, 255}, statusLine)
	drawText(img, 64, 205, 1, color.RGBA{71, 85, 105, 255}, formatDateRange(view.Event.StartDate, view.Event.EndDate))
	drawText(img, 64, 240, 1, color.RGBA{5, 150, 105, 255}, subtitleLine)
	drawText(img, 64, 275, 1, color.RGBA{5, 150, 105, 255}, summaryLine)
	drawText(img, 64, 315, 1, color.RGBA{2, 132, 199, 255}, chartLabel)

	drawHeatPreview(img, view, image.Rect(64, 340, width-64, 560))
	drawText(img, 64, 590, 1, color.RGBA{2, 132, 199, 255}, "whenwemeet.io")

	return img
}

func resultsImageLines(view service.EventView, maxOverlap int) (statusLine string, subtitleLine string, summaryLine string, chartLabel string) {
	if view.Event.IsLocked {
		statusLine = fmt.Sprintf("Final answer ready | %d responses", len(view.Participants))
		subtitleLine = "Final answer card"
		summaryLine = lockedSummary(view)
		chartLabel = "Availability snapshot"
		return
	}

	statusLine = fmt.Sprintf("Voting open | %d responses | max overlap %d", len(view.Participants), maxOverlap)
	subtitleLine = "Participation: " + participationBucket(len(view.Participants))
	summaryLine = lockedSummary(view)
	chartLabel = "Result heatmap"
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
	firstTS, err := time.Parse(time.RFC3339, first)
	if err != nil {
		return "Final slots selected"
	}
	if len(lockedStarts) == 1 {
		return "Final slot: " + firstTS.UTC().Format("Jan 2 15:04 UTC")
	}
	return fmt.Sprintf("Final slots: %s (+%d more)", firstTS.UTC().Format("Jan 2 15:04 UTC"), len(lockedStarts)-1)
}

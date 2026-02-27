package handlers

import (
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
)

type calendarOverlayRequest struct {
	ICSText             string   `json:"ics_text"`
	EventSlug           string   `json:"event_slug,omitempty"`
	OrganizerToken      string   `json:"organizer_token,omitempty"`
	EventType           string   `json:"event_type"`
	DayKeys             []string `json:"day_keys"`
	EventTimezone       string   `json:"event_timezone"`
	SlotDurationMinutes int      `json:"slot_duration_minutes"`
	RangeStart          string   `json:"range_start"`
	RangeEnd            string   `json:"range_end"`
}

type overlaySlot struct {
	DayKey       string `json:"day_key"`
	TimeKey      string `json:"time_key"`
	SlotStartUTC string `json:"slot_start_utc"`
	SlotEndUTC   string `json:"slot_end_utc"`
}

type calendarOverlayResponse struct {
	PrivacyMode    string        `json:"privacy_mode"`
	ParsedEvents   int           `json:"parsed_events"`
	BusyBlocks     []overlaySlot `json:"busy_blocks"`
	SuggestedSlots []overlaySlot `json:"suggested_slots"`
}

type busyInterval struct {
	Start time.Time
	End   time.Time
}

type minuteWindow struct {
	Start int
	End   int
}

func (h *Handler) calendarOverlayFromICS(c *gin.Context) {
	var req calendarOverlayRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid JSON body"})
		return
	}

	validated, location, startMinutes, endMinutes, err := validateCalendarOverlayRequest(req, true)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	events, err := parseBusyIntervalsFromICS(validated.ICSText)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "invalid ics_text"})
		return
	}
	c.JSON(http.StatusOK, buildCalendarOverlayResponse(validated, location, startMinutes, endMinutes, events))
}

func validateCalendarOverlayRequest(req calendarOverlayRequest, requireICS bool) (calendarOverlayRequest, *time.Location, int, int, error) {
	normalized := req
	normalized.ICSText = strings.TrimSpace(req.ICSText)
	normalized.EventSlug = strings.TrimSpace(req.EventSlug)
	normalized.OrganizerToken = strings.TrimSpace(req.OrganizerToken)
	if requireICS && normalized.ICSText == "" {
		return calendarOverlayRequest{}, nil, 0, 0, fmt.Errorf("ics_text is required")
	}
	if len(normalized.DayKeys) == 0 {
		return calendarOverlayRequest{}, nil, 0, 0, fmt.Errorf("day_keys is required")
	}
	for index := range normalized.DayKeys {
		normalized.DayKeys[index] = strings.TrimSpace(normalized.DayKeys[index])
	}

	normalized.EventType = strings.TrimSpace(req.EventType)
	if normalized.EventType == "" {
		normalized.EventType = "one_time"
	}
	if normalized.EventType != "one_time" && normalized.EventType != "recurring" {
		return calendarOverlayRequest{}, nil, 0, 0, fmt.Errorf("event_type must be one_time or recurring")
	}

	normalized.EventTimezone = strings.TrimSpace(req.EventTimezone)
	if normalized.EventTimezone == "" {
		normalized.EventTimezone = "UTC"
	}
	location, err := time.LoadLocation(normalized.EventTimezone)
	if err != nil {
		return calendarOverlayRequest{}, nil, 0, 0, fmt.Errorf("invalid event_timezone")
	}

	normalized.SlotDurationMinutes = req.SlotDurationMinutes
	if normalized.SlotDurationMinutes <= 0 {
		normalized.SlotDurationMinutes = 30
	}
	if normalized.SlotDurationMinutes > 24*60 || normalized.SlotDurationMinutes%15 != 0 {
		return calendarOverlayRequest{}, nil, 0, 0, fmt.Errorf("slot_duration_minutes must be a 15-minute increment")
	}

	normalized.RangeStart = strings.TrimSpace(req.RangeStart)
	if normalized.RangeStart == "" {
		normalized.RangeStart = "08:00"
	}
	normalized.RangeEnd = strings.TrimSpace(req.RangeEnd)
	if normalized.RangeEnd == "" {
		normalized.RangeEnd = "20:00"
	}

	startMinutes, ok := parseClockMinutes(normalized.RangeStart)
	if !ok {
		return calendarOverlayRequest{}, nil, 0, 0, fmt.Errorf("invalid range_start")
	}
	endMinutes, ok := parseClockMinutes(normalized.RangeEnd)
	if !ok || endMinutes <= startMinutes {
		return calendarOverlayRequest{}, nil, 0, 0, fmt.Errorf("invalid range_end")
	}
	if endMinutes-startMinutes < normalized.SlotDurationMinutes {
		return calendarOverlayRequest{}, nil, 0, 0, fmt.Errorf("slot duration does not fit in selected range")
	}

	return normalized, location, startMinutes, endMinutes, nil
}

func buildCalendarOverlayResponse(
	req calendarOverlayRequest,
	location *time.Location,
	startMinutes int,
	endMinutes int,
	events []busyInterval,
) calendarOverlayResponse {
	busySlots := make([]overlaySlot, 0, 128)
	suggestedSlots := make([]overlaySlot, 0, 128)
	if req.EventType == "one_time" {
		busySlots, suggestedSlots = buildOneTimeOverlay(events, req.DayKeys, startMinutes, endMinutes, req.SlotDurationMinutes, location)
	} else {
		busySlots, suggestedSlots = buildRecurringOverlay(events, req.DayKeys, startMinutes, endMinutes, req.SlotDurationMinutes, location)
	}

	sortOverlaySlots(busySlots)
	sortOverlaySlots(suggestedSlots)
	return calendarOverlayResponse{
		PrivacyMode:    "busy_free_only",
		ParsedEvents:   len(events),
		BusyBlocks:     busySlots,
		SuggestedSlots: suggestedSlots,
	}
}

func buildOneTimeOverlay(
	events []busyInterval,
	dayKeys []string,
	startMinutes int,
	endMinutes int,
	duration int,
	location *time.Location,
) ([]overlaySlot, []overlaySlot) {
	busySlots := make([]overlaySlot, 0, 128)
	suggestedSlots := make([]overlaySlot, 0, 128)

	for _, dayKey := range dayKeys {
		day, err := time.ParseInLocation("2006-01-02", strings.TrimSpace(dayKey), location)
		if err != nil {
			continue
		}
		for minute := startMinutes; minute+duration <= endMinutes; minute += 15 {
			slotStartLocal := day.Add(time.Duration(minute) * time.Minute)
			slotEndLocal := slotStartLocal.Add(time.Duration(duration) * time.Minute)
			slot := overlaySlot{
				DayKey:       dayKey,
				TimeKey:      formatClockMinutes(minute),
				SlotStartUTC: slotStartLocal.UTC().Format(time.RFC3339),
				SlotEndUTC:   slotEndLocal.UTC().Format(time.RFC3339),
			}
			if overlapsAny(events, slotStartLocal.UTC(), slotEndLocal.UTC()) {
				busySlots = append(busySlots, slot)
			} else {
				suggestedSlots = append(suggestedSlots, slot)
			}
		}
	}

	return busySlots, suggestedSlots
}

func buildRecurringOverlay(
	events []busyInterval,
	dayKeys []string,
	startMinutes int,
	endMinutes int,
	duration int,
	location *time.Location,
) ([]overlaySlot, []overlaySlot) {
	byWeekday := recurringBusyWindows(events, location)
	busySlots := make([]overlaySlot, 0, 128)
	suggestedSlots := make([]overlaySlot, 0, 128)

	for _, dayKey := range dayKeys {
		weekday, err := strconv.Atoi(strings.TrimSpace(dayKey))
		if err != nil || weekday < 0 || weekday > 6 {
			continue
		}
		referenceDate := recurringReferenceDate(weekday, location)
		windows := byWeekday[weekday]
		for minute := startMinutes; minute+duration <= endMinutes; minute += 15 {
			slotStartLocal := referenceDate.Add(time.Duration(minute) * time.Minute)
			slotEndLocal := slotStartLocal.Add(time.Duration(duration) * time.Minute)
			slot := overlaySlot{
				DayKey:       dayKey,
				TimeKey:      formatClockMinutes(minute),
				SlotStartUTC: slotStartLocal.UTC().Format(time.RFC3339),
				SlotEndUTC:   slotEndLocal.UTC().Format(time.RFC3339),
			}
			if overlapsRecurringWindow(windows, minute, minute+duration) {
				busySlots = append(busySlots, slot)
			} else {
				suggestedSlots = append(suggestedSlots, slot)
			}
		}
	}

	return busySlots, suggestedSlots
}

func recurringReferenceDate(weekday int, location *time.Location) time.Time {
	baseMonday := time.Date(2026, time.January, 5, 0, 0, 0, 0, location)
	offsetFromMonday := weekday - 1
	if weekday == 0 {
		offsetFromMonday = 6
	}
	return baseMonday.AddDate(0, 0, offsetFromMonday)
}

func recurringBusyWindows(events []busyInterval, location *time.Location) map[int][]minuteWindow {
	byWeekday := map[int][]minuteWindow{}
	for _, interval := range events {
		startLocal := interval.Start.In(location)
		endLocal := interval.End.In(location)
		if !endLocal.After(startLocal) {
			continue
		}

		dayStart := time.Date(startLocal.Year(), startLocal.Month(), startLocal.Day(), 0, 0, 0, 0, location)
		for cursor := dayStart; cursor.Before(endLocal); cursor = cursor.AddDate(0, 0, 1) {
			nextDay := cursor.AddDate(0, 0, 1)
			segStart := maxTime(startLocal, cursor)
			segEnd := minTime(endLocal, nextDay)
			if !segEnd.After(segStart) {
				continue
			}

			startMinute := segStart.Hour()*60 + segStart.Minute()
			endMinute := segEnd.Hour()*60 + segEnd.Minute()
			if segEnd.Equal(nextDay) {
				endMinute = 24 * 60
			}
			weekday := int(cursor.Weekday())
			byWeekday[weekday] = append(byWeekday[weekday], minuteWindow{
				Start: startMinute,
				End:   endMinute,
			})
		}
	}
	return byWeekday
}

func overlapsRecurringWindow(windows []minuteWindow, startMinute int, endMinute int) bool {
	for _, window := range windows {
		if startMinute < window.End && endMinute > window.Start {
			return true
		}
	}
	return false
}

func overlapsAny(events []busyInterval, startUTC time.Time, endUTC time.Time) bool {
	for _, interval := range events {
		if startUTC.Before(interval.End) && endUTC.After(interval.Start) {
			return true
		}
	}
	return false
}

func parseBusyIntervalsFromICS(ics string) ([]busyInterval, error) {
	lines := unfoldICSLines(ics)
	intervals := make([]busyInterval, 0, 32)

	inEvent := false
	var startLine, endLine string

	for _, line := range lines {
		upper := strings.ToUpper(line)
		switch upper {
		case "BEGIN:VEVENT":
			inEvent = true
			startLine = ""
			endLine = ""
			continue
		case "END:VEVENT":
			if inEvent && startLine != "" && endLine != "" {
				start, err := parseICSDateTimeLine(startLine)
				if err != nil {
					return nil, err
				}
				end, err := parseICSDateTimeLine(endLine)
				if err != nil {
					return nil, err
				}
				if end.After(start) {
					intervals = append(intervals, busyInterval{Start: start.UTC(), End: end.UTC()})
				}
			}
			inEvent = false
			continue
		}

		if !inEvent {
			continue
		}
		if strings.HasPrefix(upper, "DTSTART") {
			startLine = line
			continue
		}
		if strings.HasPrefix(upper, "DTEND") {
			endLine = line
			continue
		}
	}

	return intervals, nil
}

func unfoldICSLines(ics string) []string {
	rawLines := strings.Split(strings.ReplaceAll(ics, "\r\n", "\n"), "\n")
	lines := make([]string, 0, len(rawLines))
	for _, raw := range rawLines {
		line := strings.TrimRight(raw, "\r")
		if line == "" {
			continue
		}
		if (strings.HasPrefix(line, " ") || strings.HasPrefix(line, "\t")) && len(lines) > 0 {
			lines[len(lines)-1] += strings.TrimLeft(line, " \t")
			continue
		}
		lines = append(lines, strings.TrimSpace(line))
	}
	return lines
}

func parseICSDateTimeLine(line string) (time.Time, error) {
	parts := strings.SplitN(line, ":", 2)
	if len(parts) != 2 {
		return time.Time{}, fmt.Errorf("invalid date-time line")
	}

	key := strings.ToUpper(strings.TrimSpace(parts[0]))
	value := strings.TrimSpace(parts[1])

	params := strings.Split(key, ";")
	paramMap := map[string]string{}
	for _, param := range params[1:] {
		kv := strings.SplitN(param, "=", 2)
		if len(kv) != 2 {
			continue
		}
		paramMap[strings.TrimSpace(kv[0])] = strings.TrimSpace(kv[1])
	}

	location := time.UTC
	if tzid, ok := paramMap["TZID"]; ok && strings.TrimSpace(tzid) != "" {
		if loaded, err := time.LoadLocation(strings.TrimSpace(tzid)); err == nil {
			location = loaded
		}
	}

	if strings.EqualFold(paramMap["VALUE"], "DATE") {
		return time.ParseInLocation("20060102", value, location)
	}

	if parsed, err := time.Parse(time.RFC3339, value); err == nil {
		return parsed, nil
	}

	if strings.HasSuffix(value, "Z") {
		for _, layout := range []string{"20060102T150405Z", "20060102T1504Z"} {
			if parsed, err := time.Parse(layout, value); err == nil {
				return parsed, nil
			}
		}
	}

	for _, layout := range []string{"20060102T150405", "20060102T1504"} {
		if parsed, err := time.ParseInLocation(layout, value, location); err == nil {
			return parsed, nil
		}
	}

	return time.Time{}, fmt.Errorf("invalid date-time value")
}

func parseClockMinutes(raw string) (int, bool) {
	parts := strings.Split(strings.TrimSpace(raw), ":")
	if len(parts) != 2 {
		return 0, false
	}
	hour, err := strconv.Atoi(parts[0])
	if err != nil {
		return 0, false
	}
	minute, err := strconv.Atoi(parts[1])
	if err != nil {
		return 0, false
	}
	if hour < 0 || hour > 23 || minute < 0 || minute > 59 {
		return 0, false
	}
	return hour*60 + minute, true
}

func formatClockMinutes(total int) string {
	hour := total / 60
	minute := total % 60
	return fmt.Sprintf("%02d:%02d", hour, minute)
}

func sortOverlaySlots(slots []overlaySlot) {
	sort.Slice(slots, func(i int, j int) bool {
		if slots[i].DayKey == slots[j].DayKey {
			return slots[i].TimeKey < slots[j].TimeKey
		}
		return slots[i].DayKey < slots[j].DayKey
	})
}

func minTime(a time.Time, b time.Time) time.Time {
	if a.Before(b) {
		return a
	}
	return b
}

func maxTime(a time.Time, b time.Time) time.Time {
	if a.After(b) {
		return a
	}
	return b
}

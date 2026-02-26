package utils

import (
	"fmt"
	"strconv"
	"strings"
	"time"
)

type ICSSlot struct {
	StartUTC time.Time
	EndUTC   time.Time
}

func BuildICS(title string, startUTC time.Time, endUTC time.Time) string {
	return BuildICSMulti(title, "", []ICSSlot{{
		StartUTC: startUTC,
		EndUTC:   endUTC,
	}})
}

func BuildICSMulti(title string, slug string, slots []ICSSlot) string {
	if len(slots) == 0 {
		return ""
	}
	now := time.Now().UTC().Format("20060102T150405Z")
	escTitle := escapeICS(title)
	escapedSlug := escapeICS(strings.TrimSpace(slug))
	if escapedSlug == "" {
		escapedSlug = "whenwemeet"
	}
	lines := []string{
		"BEGIN:VCALENDAR",
		"VERSION:2.0",
		"PRODID:-//WhenWeMeet//EN",
		"CALSCALE:GREGORIAN",
		"METHOD:PUBLISH",
		fmt.Sprintf("X-WHENWEMEET-SLUG:%s", escapedSlug),
	}
	for index, slot := range slots {
		start := slot.StartUTC.UTC().Format("20060102T150405Z")
		end := slot.EndUTC.UTC().Format("20060102T150405Z")
		durationMinutes := int(slot.EndUTC.Sub(slot.StartUTC).Minutes())
		if durationMinutes < 0 {
			durationMinutes = 0
		}
		uid := fmt.Sprintf("%s-%d-%d@whenwemeet.io", normalizeUIDToken(slug), index+1, slot.StartUTC.UTC().Unix())
		lines = append(lines,
			"BEGIN:VEVENT",
			fmt.Sprintf("UID:%s", uid),
			fmt.Sprintf("DTSTAMP:%s", now),
			fmt.Sprintf("DTSTART:%s", start),
			fmt.Sprintf("DTEND:%s", end),
			fmt.Sprintf("SUMMARY:%s", escTitle),
			fmt.Sprintf("X-WHENWEMEET-SLOT-DURATION-MINUTES:%s", strconv.Itoa(durationMinutes)),
			"END:VEVENT",
		)
	}
	lines = append(lines, "END:VCALENDAR")

	return strings.Join(lines, "\r\n") + "\r\n"
}

func escapeICS(v string) string {
	repl := strings.NewReplacer("\\", "\\\\", ";", "\\;", ",", "\\,", "\n", "\\n")
	return repl.Replace(v)
}

func normalizeUIDToken(raw string) string {
	trimmed := strings.TrimSpace(strings.ToLower(raw))
	if trimmed == "" {
		return "whenwemeet"
	}
	replacer := strings.NewReplacer(" ", "-", "/", "-", "\\", "-", ":", "-", ";", "-", ",", "-", "@", "-", ".", "-")
	normalized := replacer.Replace(trimmed)
	normalized = strings.Trim(normalized, "-")
	if normalized == "" {
		return "whenwemeet"
	}
	return normalized
}

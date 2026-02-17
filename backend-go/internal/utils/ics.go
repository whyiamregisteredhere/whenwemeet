package utils

import (
	"fmt"
	"strings"
	"time"
)

func BuildICS(title string, startUTC time.Time, endUTC time.Time) string {
	now := time.Now().UTC().Format("20060102T150405Z")
	start := startUTC.UTC().Format("20060102T150405Z")
	end := endUTC.UTC().Format("20060102T150405Z")
	escTitle := escapeICS(title)

	return strings.Join([]string{
		"BEGIN:VCALENDAR",
		"VERSION:2.0",
		"PRODID:-//WhenWeMeet//EN",
		"CALSCALE:GREGORIAN",
		"BEGIN:VEVENT",
		fmt.Sprintf("UID:%d@whenwemeet.io", time.Now().UnixNano()),
		fmt.Sprintf("DTSTAMP:%s", now),
		fmt.Sprintf("DTSTART:%s", start),
		fmt.Sprintf("DTEND:%s", end),
		fmt.Sprintf("SUMMARY:%s", escTitle),
		"END:VEVENT",
		"END:VCALENDAR",
	}, "\r\n") + "\r\n"
}

func escapeICS(v string) string {
	repl := strings.NewReplacer("\\", "\\\\", ";", "\\;", ",", "\\,", "\n", "\\n")
	return repl.Replace(v)
}

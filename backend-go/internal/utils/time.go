package utils

import (
	"fmt"
	"sort"
	"time"
)

const (
	DefaultSlotDurationMinutes = 30
	minSlotDurationMinutes     = 15
	maxSlotDurationMinutes     = 24 * 60
)

type Slot struct {
	StartUTC time.Time
	EndUTC   time.Time
}

func ParseTimezone(tz string) (*time.Location, error) {
	loc, err := time.LoadLocation(tz)
	if err != nil {
		return nil, fmt.Errorf("invalid timezone: %s", tz)
	}
	return loc, nil
}

func GenerateSlots(startDate string, endDate string, dailyStart string, dailyEnd string, eventTZ string) ([]Slot, error) {
	return GenerateSlotsWithDuration(startDate, endDate, dailyStart, dailyEnd, eventTZ, DefaultSlotDurationMinutes)
}

func GenerateSlotsWithDuration(startDate string, endDate string, dailyStart string, dailyEnd string, eventTZ string, slotDurationMinutes int) ([]Slot, error) {
	loc, err := ParseTimezone(eventTZ)
	if err != nil {
		return nil, err
	}
	if slotDurationMinutes < minSlotDurationMinutes || slotDurationMinutes > maxSlotDurationMinutes || slotDurationMinutes%minSlotDurationMinutes != 0 {
		return nil, fmt.Errorf("invalid slot_duration_minutes")
	}
	slotDuration := time.Duration(slotDurationMinutes) * time.Minute

	startDay, err := time.ParseInLocation("2006-01-02", startDate, loc)
	if err != nil {
		return nil, fmt.Errorf("invalid start_date")
	}
	endDay, err := time.ParseInLocation("2006-01-02", endDate, loc)
	if err != nil {
		return nil, fmt.Errorf("invalid end_date")
	}
	if endDay.Before(startDay) {
		return nil, fmt.Errorf("end_date must be >= start_date")
	}

	startHour, startMin, err := parseHM(dailyStart)
	if err != nil {
		return nil, fmt.Errorf("invalid daily_start_time")
	}
	endHour, endMin, err := parseHM(dailyEnd)
	if err != nil {
		return nil, fmt.Errorf("invalid daily_end_time")
	}

	if endHour*60+endMin <= startHour*60+startMin {
		return nil, fmt.Errorf("daily_end_time must be after daily_start_time")
	}

	slots := make([]Slot, 0)
	for day := startDay; !day.After(endDay); day = day.AddDate(0, 0, 1) {
		windowStart := time.Date(day.Year(), day.Month(), day.Day(), startHour, startMin, 0, 0, loc)
		windowEnd := time.Date(day.Year(), day.Month(), day.Day(), endHour, endMin, 0, 0, loc)
		for t := windowStart; t.Before(windowEnd); t = t.Add(slotDuration) {
			next := t.Add(slotDuration)
			if next.After(windowEnd) {
				break
			}
			slots = append(slots, Slot{StartUTC: t.UTC(), EndUTC: next.UTC()})
		}
	}

	sort.Slice(slots, func(i, j int) bool {
		return slots[i].StartUTC.Before(slots[j].StartUTC)
	})
	return slots, nil
}

func parseHM(v string) (int, int, error) {
	formats := []string{"15:04", "15:04:05"}
	for _, f := range formats {
		t, err := time.Parse(f, v)
		if err == nil {
			return t.Hour(), t.Minute(), nil
		}
	}
	return 0, 0, fmt.Errorf("invalid time format: %s", v)
}

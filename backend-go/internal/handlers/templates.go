package handlers

import "github.com/gin-gonic/gin"

type templateSlot struct {
	Date    string `json:"date,omitempty"`
	Weekday *int   `json:"weekday,omitempty"`
	Time    string `json:"time"`
}

type templateSummary struct {
	ID                  string         `json:"id"`
	Name                string         `json:"name"`
	Description         string         `json:"description"`
	SuggestedTitle      string         `json:"suggested_title"`
	EventType           string         `json:"event_type"`
	EventTimezone       string         `json:"event_timezone"`
	SlotDurationMinutes int            `json:"slot_duration_minutes"`
	ProposedSlots       []templateSlot `json:"proposed_slots"`
}

func intPtr(v int) *int {
	return &v
}

var starterTemplates = []templateSummary{
	{
		ID:                  "study-group",
		Name:                "Study group",
		Description:         "Evening recurring sessions for classmates.",
		SuggestedTitle:      "Study Group Session",
		EventType:           "recurring",
		EventTimezone:       "UTC",
		SlotDurationMinutes: 60,
		ProposedSlots: []templateSlot{
			{Weekday: intPtr(2), Time: "18:00"},
			{Weekday: intPtr(2), Time: "19:00"},
			{Weekday: intPtr(4), Time: "18:00"},
			{Weekday: intPtr(4), Time: "19:00"},
		},
	},
	{
		ID:                  "standup",
		Name:                "Standup",
		Description:         "Weekday morning quick sync for teams.",
		SuggestedTitle:      "Team Standup",
		EventType:           "recurring",
		EventTimezone:       "UTC",
		SlotDurationMinutes: 15,
		ProposedSlots: []templateSlot{
			{Weekday: intPtr(1), Time: "09:30"},
			{Weekday: intPtr(2), Time: "09:30"},
			{Weekday: intPtr(3), Time: "09:30"},
			{Weekday: intPtr(4), Time: "09:30"},
			{Weekday: intPtr(5), Time: "09:30"},
		},
	},
	{
		ID:                  "dnd-night",
		Name:                "D&D night",
		Description:         "One-time weekend session planning.",
		SuggestedTitle:      "D&D Session",
		EventType:           "one_time",
		EventTimezone:       "UTC",
		SlotDurationMinutes: 180,
		ProposedSlots: []templateSlot{
			{Date: "2026-01-16", Time: "18:00"},
			{Date: "2026-01-17", Time: "18:00"},
			{Date: "2026-01-18", Time: "18:00"},
		},
	},
	{
		ID:                  "interview-loop",
		Name:                "Interview loop",
		Description:         "One-time hiring panel blocks.",
		SuggestedTitle:      "Interview Loop",
		EventType:           "one_time",
		EventTimezone:       "UTC",
		SlotDurationMinutes: 60,
		ProposedSlots: []templateSlot{
			{Date: "2026-01-13", Time: "10:00"},
			{Date: "2026-01-13", Time: "11:00"},
			{Date: "2026-01-14", Time: "10:00"},
			{Date: "2026-01-14", Time: "11:00"},
		},
	},
}

func (h *Handler) listTemplates(c *gin.Context) {
	c.JSON(200, gin.H{"templates": starterTemplates})
}

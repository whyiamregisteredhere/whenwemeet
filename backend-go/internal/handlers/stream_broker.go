package handlers

import (
	"fmt"
	"math"
	"sync"
	"time"
)

type eventStreamBrokerOptions struct {
	MinInterval          time.Duration
	SoftPerEvent         int
	SoftGlobal           int
	DegradedPerEvent     int
	DegradedGlobal       int
	MaxPerEvent          int
	MaxGlobal            int
	RetryAfter           time.Duration
	DegradedTimeoutHint  time.Duration
	DegradedRetryHint    time.Duration
	ForceDisable         bool
	AutoDisable429Count  int
	AutoDisable429Window time.Duration
	AutoDisableDuration  time.Duration
}

type eventStreamPressureHint struct {
	Degraded              bool
	SoftWarningScope      string
	SoftWarningCount      int
	SuggestedTimeoutMS    int
	SuggestedRetryDelayMS int
}

type eventStreamStats struct {
	ActiveWaitersGlobal int            `json:"active_waiters_global"`
	ActiveWaitersBySlug map[string]int `json:"active_waiters_by_slug"`
	LongPoll429Total    uint64         `json:"long_poll_429_total"`
	LongPoll429Recent   int            `json:"long_poll_429_recent"`
	LongPollSamples     int            `json:"long_poll_samples"`
	LongPollP95MS       int            `json:"long_poll_p95_ms"`
	LiveUpdatesDisabled bool           `json:"live_updates_disabled"`
	LiveUpdatesReason   string         `json:"live_updates_reason"`
	LiveUpdatesUntilUTC string         `json:"live_updates_until_utc,omitempty"`
}

type errTooManyLongPollWaiters struct {
	retryAfter time.Duration
	scope      string
	current    int
	limit      int
}

func (e errTooManyLongPollWaiters) Error() string {
	return fmt.Sprintf("too many %s long-poll waiters (%d/%d)", e.scope, e.current, e.limit)
}

func (e errTooManyLongPollWaiters) RetryAfter() time.Duration {
	if e.retryAfter <= 0 {
		return 2 * time.Second
	}
	return e.retryAfter
}

type errLiveUpdatesDisabled struct {
	retryAfter time.Duration
	reason     string
}

func (e errLiveUpdatesDisabled) Error() string {
	if e.reason == "" {
		return "live updates temporarily disabled"
	}
	return fmt.Sprintf("live updates temporarily disabled (%s)", e.reason)
}

func (e errLiveUpdatesDisabled) RetryAfter() time.Duration {
	if e.retryAfter <= 0 {
		return 10 * time.Second
	}
	return e.retryAfter
}

func (e errLiveUpdatesDisabled) Reason() string {
	return e.reason
}

type eventStreamBroker struct {
	mu                        sync.RWMutex
	rooms                     map[string]*eventStreamRoom
	opts                      eventStreamBrokerOptions
	now                       func() time.Time
	activeWaitersGlobal       int
	longPoll429Total          uint64
	longPoll429WindowCount    int
	longPoll429WindowStart    time.Time
	longPollDurations         []time.Duration
	longPollDurationIdx       int
	longPollSampleCount       int
	liveUpdatesDisabledUntil  time.Time
	liveUpdatesDisabledReason string
}

type eventStreamRoom struct {
	subscribers map[chan uint64]struct{}
	revision    uint64
	nextEmitAt  time.Time
	timer       *time.Timer
}

func newEventStreamBroker(opts eventStreamBrokerOptions) *eventStreamBroker {
	minInterval := opts.MinInterval
	if minInterval <= 0 {
		minInterval = 3 * time.Second
	}
	if opts.RetryAfter <= 0 {
		opts.RetryAfter = 2 * time.Second
	}
	if opts.DegradedTimeoutHint <= 0 {
		opts.DegradedTimeoutHint = 40 * time.Second
	}
	if opts.DegradedRetryHint <= 0 {
		opts.DegradedRetryHint = 3 * time.Second
	}
	if opts.AutoDisable429Window <= 0 {
		opts.AutoDisable429Window = 1 * time.Minute
	}
	if opts.AutoDisableDuration <= 0 {
		opts.AutoDisableDuration = 5 * time.Minute
	}
	opts.MinInterval = minInterval
	return &eventStreamBroker{
		rooms:             make(map[string]*eventStreamRoom),
		opts:              opts,
		now:               time.Now,
		longPollDurations: make([]time.Duration, 512),
	}
}

func (b *eventStreamBroker) Subscribe(slug string) (<-chan uint64, func(), eventStreamPressureHint, error) {
	ch := make(chan uint64, 1)

	b.mu.Lock()
	if disabledErr := b.liveUpdatesDisabledErrLocked(); disabledErr != nil {
		b.mu.Unlock()
		return nil, nil, eventStreamPressureHint{}, disabledErr
	}
	room, ok := b.rooms[slug]
	if !ok {
		room = &eventStreamRoom{
			subscribers: make(map[chan uint64]struct{}),
		}
		b.rooms[slug] = room
	}
	nextPerEvent := len(room.subscribers) + 1
	nextGlobal := b.activeWaitersGlobal + 1

	if b.opts.MaxPerEvent > 0 && nextPerEvent > b.opts.MaxPerEvent {
		b.record429AndMaybeDisableLocked("event_waiter_cap")
		b.mu.Unlock()
		return nil, nil, eventStreamPressureHint{}, errTooManyLongPollWaiters{
			retryAfter: b.opts.RetryAfter,
			scope:      "event",
			current:    nextPerEvent,
			limit:      b.opts.MaxPerEvent,
		}
	}
	if b.opts.MaxGlobal > 0 && nextGlobal > b.opts.MaxGlobal {
		b.record429AndMaybeDisableLocked("global_waiter_cap")
		b.mu.Unlock()
		return nil, nil, eventStreamPressureHint{}, errTooManyLongPollWaiters{
			retryAfter: b.opts.RetryAfter,
			scope:      "global",
			current:    nextGlobal,
			limit:      b.opts.MaxGlobal,
		}
	}

	room.subscribers[ch] = struct{}{}
	b.activeWaitersGlobal++

	hint := eventStreamPressureHint{}
	if b.opts.SoftPerEvent > 0 && nextPerEvent == b.opts.SoftPerEvent {
		hint.SoftWarningScope = "event"
		hint.SoftWarningCount = nextPerEvent
	}
	if b.opts.SoftGlobal > 0 && nextGlobal == b.opts.SoftGlobal {
		hint.SoftWarningScope = "global"
		hint.SoftWarningCount = nextGlobal
	}
	if (b.opts.DegradedPerEvent > 0 && nextPerEvent >= b.opts.DegradedPerEvent) ||
		(b.opts.DegradedGlobal > 0 && nextGlobal >= b.opts.DegradedGlobal) {
		hint.Degraded = true
		hint.SuggestedTimeoutMS = int(b.opts.DegradedTimeoutHint / time.Millisecond)
		hint.SuggestedRetryDelayMS = int(b.opts.DegradedRetryHint / time.Millisecond)
	}

	b.mu.Unlock()

	cancel := func() {
		b.mu.Lock()
		defer b.mu.Unlock()
		room, ok := b.rooms[slug]
		if !ok {
			return
		}
		if _, exists := room.subscribers[ch]; !exists {
			return
		}
		delete(room.subscribers, ch)
		if b.activeWaitersGlobal > 0 {
			b.activeWaitersGlobal--
		}
		if len(room.subscribers) == 0 && room.timer != nil {
			room.timer.Stop()
			room.timer = nil
		}
	}

	return ch, cancel, hint, nil
}

func (b *eventStreamBroker) record429AndMaybeDisableLocked(reason string) {
	b.longPoll429Total++
	now := b.now()
	if b.longPoll429WindowStart.IsZero() || now.Sub(b.longPoll429WindowStart) > b.opts.AutoDisable429Window {
		b.longPoll429WindowStart = now
		b.longPoll429WindowCount = 0
	}
	b.longPoll429WindowCount++
	if b.opts.AutoDisable429Count > 0 && b.longPoll429WindowCount >= b.opts.AutoDisable429Count {
		b.liveUpdatesDisabledUntil = now.Add(b.opts.AutoDisableDuration)
		b.liveUpdatesDisabledReason = reason
		b.longPoll429WindowStart = now
		b.longPoll429WindowCount = 0
	}
}

func (b *eventStreamBroker) ObserveLongPollDuration(d time.Duration) {
	if d <= 0 {
		return
	}
	b.mu.Lock()
	defer b.mu.Unlock()
	idx := b.longPollDurationIdx % len(b.longPollDurations)
	b.longPollDurations[idx] = d
	b.longPollDurationIdx = (idx + 1) % len(b.longPollDurations)
	if b.longPollSampleCount < len(b.longPollDurations) {
		b.longPollSampleCount++
	}
}

func (b *eventStreamBroker) Stats() eventStreamStats {
	b.mu.RLock()
	defer b.mu.RUnlock()
	disabledReason := ""
	disabledUntil := ""
	liveDisabled := false
	now := b.now()
	if b.opts.ForceDisable {
		liveDisabled = true
		disabledReason = "forced_off"
	} else if now.Before(b.liveUpdatesDisabledUntil) {
		liveDisabled = true
		disabledReason = b.liveUpdatesDisabledReason
		disabledUntil = b.liveUpdatesDisabledUntil.UTC().Format(time.RFC3339)
	}
	bySlug := make(map[string]int, len(b.rooms))
	for slug, room := range b.rooms {
		if len(room.subscribers) == 0 {
			continue
		}
		bySlug[slug] = len(room.subscribers)
	}
	return eventStreamStats{
		ActiveWaitersGlobal: b.activeWaitersGlobal,
		ActiveWaitersBySlug: bySlug,
		LongPoll429Total:    b.longPoll429Total,
		LongPoll429Recent:   b.longPoll429WindowCount,
		LongPollSamples:     b.longPollSampleCount,
		LongPollP95MS:       b.longPollP95MSLocked(),
		LiveUpdatesDisabled: liveDisabled,
		LiveUpdatesReason:   disabledReason,
		LiveUpdatesUntilUTC: disabledUntil,
	}
}

func (b *eventStreamBroker) liveUpdatesDisabledErrLocked() error {
	if b.opts.ForceDisable {
		return errLiveUpdatesDisabled{
			retryAfter: 1 * time.Hour,
			reason:     "forced_off",
		}
	}
	now := b.now()
	if now.After(b.liveUpdatesDisabledUntil) {
		return nil
	}
	retryAfter := time.Until(b.liveUpdatesDisabledUntil)
	if retryAfter < b.opts.RetryAfter {
		retryAfter = b.opts.RetryAfter
	}
	return errLiveUpdatesDisabled{
		retryAfter: retryAfter,
		reason:     b.liveUpdatesDisabledReason,
	}
}

func (b *eventStreamBroker) longPollP95MSLocked() int {
	if b.longPollSampleCount == 0 {
		return 0
	}
	samples := make([]time.Duration, 0, b.longPollSampleCount)
	for i := 0; i < b.longPollSampleCount; i++ {
		samples = append(samples, b.longPollDurations[i])
	}
	sortDurations(samples)
	pos := int(math.Ceil(0.95*float64(len(samples)))) - 1
	if pos < 0 {
		pos = 0
	}
	if pos >= len(samples) {
		pos = len(samples) - 1
	}
	return int(samples[pos] / time.Millisecond)
}

func sortDurations(durations []time.Duration) {
	if len(durations) < 2 {
		return
	}
	for i := 0; i < len(durations)-1; i++ {
		for j := i + 1; j < len(durations); j++ {
			if durations[j] < durations[i] {
				durations[i], durations[j] = durations[j], durations[i]
			}
		}
	}
}

func (b *eventStreamBroker) CurrentRevision(slug string) uint64 {
	b.mu.RLock()
	defer b.mu.RUnlock()
	room, ok := b.rooms[slug]
	if !ok {
		return 0
	}
	return room.revision
}

func (b *eventStreamBroker) Publish(slug string) {
	var (
		subscribers []chan uint64
		revision    uint64
	)
	b.mu.Lock()
	room, ok := b.rooms[slug]
	if !ok {
		room = &eventStreamRoom{
			subscribers: make(map[chan uint64]struct{}),
		}
		b.rooms[slug] = room
	}
	room.revision++
	revision = room.revision
	if len(room.subscribers) == 0 {
		b.mu.Unlock()
		return
	}
	now := b.now()
	if room.nextEmitAt.IsZero() || !now.Before(room.nextEmitAt) {
		room.nextEmitAt = now.Add(b.opts.MinInterval)
		subscribers = make([]chan uint64, 0, len(room.subscribers))
		for ch := range room.subscribers {
			subscribers = append(subscribers, ch)
		}
		b.mu.Unlock()
		b.notify(subscribers, revision)
		return
	}
	if room.timer == nil {
		delay := time.Until(room.nextEmitAt)
		if delay < 0 {
			delay = 0
		}
		room.timer = time.AfterFunc(delay, func() {
			b.flushDue(slug)
		})
	}
	b.mu.Unlock()
}

func (b *eventStreamBroker) flushDue(slug string) {
	var (
		subscribers []chan uint64
		revision    uint64
	)

	b.mu.Lock()
	room, ok := b.rooms[slug]
	if !ok || len(room.subscribers) == 0 {
		if ok {
			room.timer = nil
		}
		b.mu.Unlock()
		return
	}
	room.timer = nil
	now := b.now()
	if now.Before(room.nextEmitAt) {
		delay := time.Until(room.nextEmitAt)
		if delay < 0 {
			delay = 0
		}
		room.timer = time.AfterFunc(delay, func() {
			b.flushDue(slug)
		})
		b.mu.Unlock()
		return
	}
	room.nextEmitAt = now.Add(b.opts.MinInterval)
	revision = room.revision
	subscribers = make([]chan uint64, 0, len(room.subscribers))
	for ch := range room.subscribers {
		subscribers = append(subscribers, ch)
	}
	b.mu.Unlock()

	b.notify(subscribers, revision)
}

func (b *eventStreamBroker) notify(subscribers []chan uint64, revision uint64) {
	for _, ch := range subscribers {
		select {
		case ch <- revision:
		default:
			select {
			case <-ch:
			default:
			}
			select {
			case ch <- revision:
			default:
			}
		}
	}
}

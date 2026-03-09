package handlers

import (
	"sync"
	"time"
)

type eventStreamBroker struct {
	mu          sync.RWMutex
	rooms       map[string]*eventStreamRoom
	minInterval time.Duration
	now         func() time.Time
}

type eventStreamRoom struct {
	subscribers map[chan struct{}]struct{}
	nextEmitAt  time.Time
	timer       *time.Timer
}

func newEventStreamBroker(minInterval time.Duration) *eventStreamBroker {
	return &eventStreamBroker{
		rooms:       make(map[string]*eventStreamRoom),
		minInterval: minInterval,
		now:         time.Now,
	}
}

func (b *eventStreamBroker) Subscribe(slug string) (<-chan struct{}, func()) {
	ch := make(chan struct{}, 1)

	b.mu.Lock()
	room, ok := b.rooms[slug]
	if !ok {
		room = &eventStreamRoom{
			subscribers: make(map[chan struct{}]struct{}),
		}
		b.rooms[slug] = room
	}
	room.subscribers[ch] = struct{}{}
	b.mu.Unlock()

	cancel := func() {
		b.mu.Lock()
		defer b.mu.Unlock()
		room, ok := b.rooms[slug]
		if !ok {
			return
		}
		delete(room.subscribers, ch)
		if len(room.subscribers) == 0 {
			if room.timer != nil {
				room.timer.Stop()
				room.timer = nil
			}
			delete(b.rooms, slug)
		}
	}

	return ch, cancel
}

func (b *eventStreamBroker) Publish(slug string) {
	b.mu.RLock()
	room, ok := b.rooms[slug]
	if !ok || len(room.subscribers) == 0 {
		b.mu.RUnlock()
		return
	}
	subscribers := make([]chan struct{}, 0, len(room.subscribers))
	for ch := range room.subscribers {
		subscribers = append(subscribers, ch)
	}
	b.mu.RUnlock()

	if b.minInterval <= 0 {
		b.notify(subscribers)
		return
	}

	now := b.now()

	b.mu.Lock()
	room, ok = b.rooms[slug]
	if !ok || len(room.subscribers) == 0 {
		b.mu.Unlock()
		return
	}
	if room.nextEmitAt.IsZero() || !now.Before(room.nextEmitAt) {
		room.nextEmitAt = now.Add(b.minInterval)
		subscribers = subscribers[:0]
		for ch := range room.subscribers {
			subscribers = append(subscribers, ch)
		}
		b.mu.Unlock()
		b.notify(subscribers)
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
	var subscribers []chan struct{}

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
	room.nextEmitAt = now.Add(b.minInterval)
	subscribers = make([]chan struct{}, 0, len(room.subscribers))
	for ch := range room.subscribers {
		subscribers = append(subscribers, ch)
	}
	b.mu.Unlock()

	b.notify(subscribers)
}

func (b *eventStreamBroker) notify(subscribers []chan struct{}) {
	for _, ch := range subscribers {
		select {
		case ch <- struct{}{}:
		default:
		}
	}
}

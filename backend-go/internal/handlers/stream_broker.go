package handlers

import "sync"

type eventStreamBroker struct {
	mu    sync.RWMutex
	rooms map[string]map[chan struct{}]struct{}
}

func newEventStreamBroker() *eventStreamBroker {
	return &eventStreamBroker{
		rooms: make(map[string]map[chan struct{}]struct{}),
	}
}

func (b *eventStreamBroker) Subscribe(slug string) (<-chan struct{}, func()) {
	ch := make(chan struct{}, 1)

	b.mu.Lock()
	if _, ok := b.rooms[slug]; !ok {
		b.rooms[slug] = make(map[chan struct{}]struct{})
	}
	b.rooms[slug][ch] = struct{}{}
	b.mu.Unlock()

	cancel := func() {
		b.mu.Lock()
		defer b.mu.Unlock()
		room, ok := b.rooms[slug]
		if !ok {
			return
		}
		delete(room, ch)
		if len(room) == 0 {
			delete(b.rooms, slug)
		}
	}

	return ch, cancel
}

func (b *eventStreamBroker) Publish(slug string) {
	b.mu.RLock()
	room, ok := b.rooms[slug]
	if !ok || len(room) == 0 {
		b.mu.RUnlock()
		return
	}
	subscribers := make([]chan struct{}, 0, len(room))
	for ch := range room {
		subscribers = append(subscribers, ch)
	}
	b.mu.RUnlock()

	for _, ch := range subscribers {
		select {
		case ch <- struct{}{}:
		default:
		}
	}
}

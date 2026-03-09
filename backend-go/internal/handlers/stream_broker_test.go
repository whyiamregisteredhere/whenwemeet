package handlers

import (
	"testing"
	"time"
)

func waitForSignal(t *testing.T, ch <-chan struct{}, timeout time.Duration) {
	t.Helper()
	select {
	case <-ch:
	case <-time.After(timeout):
		t.Fatalf("expected signal within %s", timeout)
	}
}

func assertNoSignal(t *testing.T, ch <-chan struct{}, timeout time.Duration) {
	t.Helper()
	select {
	case <-ch:
		t.Fatalf("unexpected signal within %s", timeout)
	case <-time.After(timeout):
	}
}

func TestEventStreamBroker_FirstPublishNotifiesImmediately(t *testing.T) {
	b := newEventStreamBroker(50 * time.Millisecond)
	updates, cancel := b.Subscribe("evt")
	defer cancel()

	started := time.Now()
	b.Publish("evt")
	waitForSignal(t, updates, 25*time.Millisecond)
	if elapsed := time.Since(started); elapsed > 25*time.Millisecond {
		t.Fatalf("expected immediate notify, took %s", elapsed)
	}
}

func TestEventStreamBroker_CoalescesBurstWithinInterval(t *testing.T) {
	interval := 60 * time.Millisecond
	b := newEventStreamBroker(interval)
	updates, cancel := b.Subscribe("evt")
	defer cancel()

	b.Publish("evt")
	waitForSignal(t, updates, 25*time.Millisecond)

	for i := 0; i < 8; i++ {
		b.Publish("evt")
	}

	// No second notification should be emitted immediately while inside interval.
	assertNoSignal(t, updates, 30*time.Millisecond)

	// A single coalesced notification should arrive once cooldown window opens.
	waitForSignal(t, updates, 120*time.Millisecond)

	// No additional queued notifications should remain from burst.
	assertNoSignal(t, updates, 30*time.Millisecond)
}

func TestEventStreamBroker_UnsubscribeRemovesRoomAndStopsPendingTimer(t *testing.T) {
	interval := 50 * time.Millisecond
	b := newEventStreamBroker(interval)
	updates, cancel := b.Subscribe("evt")

	b.Publish("evt")
	waitForSignal(t, updates, 25*time.Millisecond)

	// Publish again to create a delayed flush timer, then unsubscribe.
	b.Publish("evt")
	cancel()
	time.Sleep(interval * 2)

	b.mu.RLock()
	_, ok := b.rooms["evt"]
	b.mu.RUnlock()
	if ok {
		t.Fatalf("expected room to be removed after unsubscribe")
	}
}

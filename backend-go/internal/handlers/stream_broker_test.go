package handlers

import (
	"errors"
	"testing"
	"time"
)

func waitForSignal(t *testing.T, ch <-chan uint64, timeout time.Duration) uint64 {
	t.Helper()
	select {
	case revision := <-ch:
		return revision
	case <-time.After(timeout):
		t.Fatalf("expected signal within %s", timeout)
		return 0
	}
}

func assertNoSignal(t *testing.T, ch <-chan uint64, timeout time.Duration) {
	t.Helper()
	select {
	case <-ch:
		t.Fatalf("unexpected signal within %s", timeout)
	case <-time.After(timeout):
	}
}

func TestEventStreamBroker_FirstPublishNotifiesImmediately(t *testing.T) {
	b := newEventStreamBroker(eventStreamBrokerOptions{MinInterval: 50 * time.Millisecond})
	updates, cancel, hint, err := b.Subscribe("evt")
	if err != nil {
		t.Fatalf("subscribe failed: %v", err)
	}
	if hint.Degraded {
		t.Fatalf("unexpected degraded hint")
	}
	defer cancel()

	started := time.Now()
	b.Publish("evt")
	if revision := waitForSignal(t, updates, 25*time.Millisecond); revision != 1 {
		t.Fatalf("expected revision 1, got %d", revision)
	}
	if elapsed := time.Since(started); elapsed > 25*time.Millisecond {
		t.Fatalf("expected immediate notify, took %s", elapsed)
	}
}

func TestEventStreamBroker_CoalescesBurstWithinInterval(t *testing.T) {
	interval := 60 * time.Millisecond
	b := newEventStreamBroker(eventStreamBrokerOptions{MinInterval: interval})
	updates, cancel, _, err := b.Subscribe("evt")
	if err != nil {
		t.Fatalf("subscribe failed: %v", err)
	}
	defer cancel()

	b.Publish("evt")
	if revision := waitForSignal(t, updates, 25*time.Millisecond); revision != 1 {
		t.Fatalf("expected revision 1, got %d", revision)
	}

	for i := 0; i < 8; i++ {
		b.Publish("evt")
	}

	// No second notification should be emitted immediately while inside interval.
	assertNoSignal(t, updates, 30*time.Millisecond)

	// A single coalesced notification should arrive once cooldown window opens.
	if revision := waitForSignal(t, updates, 120*time.Millisecond); revision != 9 {
		t.Fatalf("expected coalesced revision 9, got %d", revision)
	}

	// No additional queued notifications should remain from burst.
	assertNoSignal(t, updates, 30*time.Millisecond)
}

func TestEventStreamBroker_UnsubscribeStopsPendingTimerAndPreservesRevisionState(t *testing.T) {
	interval := 50 * time.Millisecond
	b := newEventStreamBroker(eventStreamBrokerOptions{MinInterval: interval})
	updates, cancel, _, err := b.Subscribe("evt")
	if err != nil {
		t.Fatalf("subscribe failed: %v", err)
	}

	b.Publish("evt")
	waitForSignal(t, updates, 25*time.Millisecond)

	// Publish again to create a delayed flush timer, then unsubscribe.
	b.Publish("evt")
	cancel()
	time.Sleep(interval * 2)

	if got := b.CurrentRevision("evt"); got != 2 {
		t.Fatalf("expected revision to remain 2 after unsubscribe, got %d", got)
	}

	// No subscriber means publish updates revision but emits nothing.
	b.Publish("evt")
	if got := b.CurrentRevision("evt"); got != 3 {
		t.Fatalf("expected revision 3 after publish without subscribers, got %d", got)
	}
}

func TestEventStreamBroker_SubscribeRespectsHardCaps(t *testing.T) {
	b := newEventStreamBroker(eventStreamBrokerOptions{
		MinInterval: 50 * time.Millisecond,
		MaxPerEvent: 1,
		MaxGlobal:   2,
		RetryAfter:  5 * time.Second,
	})
	_, cancelOne, _, err := b.Subscribe("evt")
	if err != nil {
		t.Fatalf("first subscribe failed: %v", err)
	}
	defer cancelOne()

	_, cancelTwo, _, err := b.Subscribe("evt")
	if err == nil {
		t.Fatalf("expected per-event cap rejection")
	}
	var capErr errTooManyLongPollWaiters
	if !errors.As(err, &capErr) {
		t.Fatalf("expected cap error type, got %T", err)
	}
	if capErr.scope != "event" {
		t.Fatalf("expected event scope, got %s", capErr.scope)
	}
	if capErr.RetryAfter() != 5*time.Second {
		t.Fatalf("expected retry-after to be 5s, got %s", capErr.RetryAfter())
	}
	if cancelTwo != nil {
		defer cancelTwo()
	}
}

func TestEventStreamBroker_SubscribeEmitsSoftAndDegradedHints(t *testing.T) {
	b := newEventStreamBroker(eventStreamBrokerOptions{
		MinInterval:         50 * time.Millisecond,
		SoftPerEvent:        2,
		DegradedPerEvent:    2,
		DegradedTimeoutHint: 45 * time.Second,
		DegradedRetryHint:   4 * time.Second,
	})
	_, cancelOne, hintOne, err := b.Subscribe("evt")
	if err != nil {
		t.Fatalf("first subscribe failed: %v", err)
	}
	defer cancelOne()
	if hintOne.SoftWarningScope != "" || hintOne.Degraded {
		t.Fatalf("unexpected hint on first subscribe: %+v", hintOne)
	}

	_, cancelTwo, hintTwo, err := b.Subscribe("evt")
	if err != nil {
		t.Fatalf("second subscribe failed: %v", err)
	}
	defer cancelTwo()
	if hintTwo.SoftWarningScope != "event" {
		t.Fatalf("expected event soft warning, got %+v", hintTwo)
	}
	if !hintTwo.Degraded {
		t.Fatalf("expected degraded hint")
	}
	if hintTwo.SuggestedTimeoutMS != 45000 {
		t.Fatalf("unexpected timeout hint: %d", hintTwo.SuggestedTimeoutMS)
	}
	if hintTwo.SuggestedRetryDelayMS != 4000 {
		t.Fatalf("unexpected retry hint: %d", hintTwo.SuggestedRetryDelayMS)
	}
}

func TestEventStreamBroker_AutoDisablesLiveUpdatesAfter429Burst(t *testing.T) {
	b := newEventStreamBroker(eventStreamBrokerOptions{
		MinInterval:          50 * time.Millisecond,
		MaxPerEvent:          1,
		AutoDisable429Count:  2,
		AutoDisable429Window: 1 * time.Minute,
		AutoDisableDuration:  2 * time.Minute,
	})
	_, cancel, _, err := b.Subscribe("evt")
	if err != nil {
		t.Fatalf("first subscribe failed: %v", err)
	}
	defer cancel()

	_, _, _, err = b.Subscribe("evt")
	if err == nil {
		t.Fatalf("expected first cap error")
	}
	_, _, _, err = b.Subscribe("evt")
	if err == nil {
		t.Fatalf("expected second cap error")
	}

	stats := b.Stats()
	if !stats.LiveUpdatesDisabled {
		t.Fatalf("expected live updates disabled after repeated 429s")
	}
	if stats.LiveUpdatesReason != "event_waiter_cap" {
		t.Fatalf("unexpected disable reason %q", stats.LiveUpdatesReason)
	}

	_, _, _, err = b.Subscribe("another")
	if err == nil {
		t.Fatalf("expected live-updates disabled error")
	}
	var disabledErr errLiveUpdatesDisabled
	if !errors.As(err, &disabledErr) {
		t.Fatalf("expected disabled error type, got %T", err)
	}
}

func TestEventStreamBroker_ForceDisableAlwaysReturnsManualModeError(t *testing.T) {
	b := newEventStreamBroker(eventStreamBrokerOptions{
		MinInterval:  50 * time.Millisecond,
		ForceDisable: true,
	})
	_, _, _, err := b.Subscribe("evt")
	if err == nil {
		t.Fatalf("expected force-disable error")
	}
	var disabledErr errLiveUpdatesDisabled
	if !errors.As(err, &disabledErr) {
		t.Fatalf("expected disabled error type, got %T", err)
	}
	if disabledErr.Reason() != "forced_off" {
		t.Fatalf("expected forced_off reason, got %q", disabledErr.Reason())
	}
}

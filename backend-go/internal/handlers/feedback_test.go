package handlers

import (
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"commontime-go/internal/repository"
	"commontime-go/internal/service"

	"github.com/gin-gonic/gin"
	"github.com/gin-gonic/gin/binding"
)

func newFeedbackTestRouter(t *testing.T, feedbackRepo repository.FeedbackRepository) *gin.Engine {
	t.Helper()
	binding.EnableDecoderDisallowUnknownFields = true
	gin.SetMode(gin.TestMode)
	svc := service.New(newHandlersFakeRepo())
	h := NewWithOptions(svc, HandlerOptions{FeedbackRepo: feedbackRepo})
	r := gin.New()
	h.Register(r)
	return r
}

func TestSubmitFeedback_AppendsJSONLRecord(t *testing.T) {
	storePath := filepath.Join(t.TempDir(), "feedback", "feedback.jsonl")
	feedbackRepo, err := repository.NewFileFeedbackRepo(storePath)
	if err != nil {
		t.Fatalf("init feedback repo: %v", err)
	}

	r := newFeedbackTestRouter(t, feedbackRepo)
	payload := `{
		"category":"feature_request",
		"sentiment":"confusing",
		"message":"<script>alert(1)</script>",
		"source_surface":"event_page",
		"source_moment":"vote_success",
		"event_slug":"team-sync",
		"is_organizer_view":false,
		"locale":"en",
		"theme":"dark",
		"viewport_class":"mobile",
		"event_state":"open"
	}`
	resp := performRequestWithHeaders(r, http.MethodPost, "/api/feedback", payload, map[string]string{
		"User-Agent":   "feedback-test/1.0",
		"X-Request-Id": "req-123",
	})
	if resp.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d: %s", resp.Code, resp.Body.String())
	}

	raw, err := os.ReadFile(storePath)
	if err != nil {
		t.Fatalf("read feedback store: %v", err)
	}
	lines := strings.Split(strings.TrimSpace(string(raw)), "\n")
	if len(lines) != 1 {
		t.Fatalf("expected 1 feedback line, got %d", len(lines))
	}

	var entry repository.FeedbackEntry
	if err := json.Unmarshal([]byte(lines[0]), &entry); err != nil {
		t.Fatalf("decode feedback entry: %v", err)
	}
	if entry.Message != "<script>alert(1)</script>" {
		t.Fatalf("expected inert script string, got %q", entry.Message)
	}
	if entry.SourceMoment != "vote_success" || entry.SourceSurface != "event_page" {
		t.Fatalf("unexpected source metadata: %+v", entry)
	}
	if entry.ClientIP == "" || entry.UserAgent != "feedback-test/1.0" || entry.RequestID != "req-123" {
		t.Fatalf("expected enriched metadata, got %+v", entry)
	}
}

func TestSubmitFeedback_RejectsUnknownFields(t *testing.T) {
	feedbackRepo, err := repository.NewFileFeedbackRepo(filepath.Join(t.TempDir(), "feedback.jsonl"))
	if err != nil {
		t.Fatalf("init feedback repo: %v", err)
	}

	r := newFeedbackTestRouter(t, feedbackRepo)
	resp := performRequest(r, http.MethodPost, "/api/feedback", `{
		"category":"broken",
		"source_surface":"event_page",
		"source_moment":"manual_footer",
		"viewport_class":"desktop",
		"unexpected":"x"
	}`)
	if resp.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d: %s", resp.Code, resp.Body.String())
	}
}

func TestSubmitFeedback_RejectsEmptyCategoryAndMessage(t *testing.T) {
	feedbackRepo, err := repository.NewFileFeedbackRepo(filepath.Join(t.TempDir(), "feedback.jsonl"))
	if err != nil {
		t.Fatalf("init feedback repo: %v", err)
	}

	r := newFeedbackTestRouter(t, feedbackRepo)
	resp := performRequest(r, http.MethodPost, "/api/feedback", `{
		"category":"   ",
		"message":"   ",
		"source_surface":"event_page",
		"source_moment":"manual_footer",
		"viewport_class":"desktop"
	}`)
	if resp.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d: %s", resp.Code, resp.Body.String())
	}
	if !strings.Contains(resp.Body.String(), "category or message is required") {
		t.Fatalf("unexpected body: %s", resp.Body.String())
	}
}

func TestSubmitFeedback_RejectsOversizedMessage(t *testing.T) {
	feedbackRepo, err := repository.NewFileFeedbackRepo(filepath.Join(t.TempDir(), "feedback.jsonl"))
	if err != nil {
		t.Fatalf("init feedback repo: %v", err)
	}

	r := newFeedbackTestRouter(t, feedbackRepo)
	resp := performRequest(r, http.MethodPost, "/api/feedback", `{
		"message":"`+strings.Repeat("x", feedbackMaxMessageRunes+1)+`",
		"source_surface":"event_page",
		"source_moment":"manual_footer",
		"viewport_class":"desktop"
	}`)
	if resp.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d: %s", resp.Code, resp.Body.String())
	}
	if !strings.Contains(resp.Body.String(), "message too large") {
		t.Fatalf("unexpected body: %s", resp.Body.String())
	}
}

func TestSubmitFeedback_CreatesStoreParentDirectory(t *testing.T) {
	storePath := filepath.Join(t.TempDir(), "nested", "deeper", "feedback.jsonl")
	feedbackRepo, err := repository.NewFileFeedbackRepo(storePath)
	if err != nil {
		t.Fatalf("init feedback repo: %v", err)
	}

	r := newFeedbackTestRouter(t, feedbackRepo)
	resp := performRequest(r, http.MethodPost, "/api/feedback", `{
		"category":"confusing",
		"source_surface":"create_page",
		"source_moment":"create_success",
		"viewport_class":"desktop"
	}`)
	if resp.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d: %s", resp.Code, resp.Body.String())
	}
	if _, err := os.Stat(storePath); err != nil {
		t.Fatalf("expected feedback file to exist: %v", err)
	}
}

func TestSubmitFeedback_ReturnsCleanErrorOnWriteFailure(t *testing.T) {
	storeDir := t.TempDir()
	feedbackRepo, err := repository.NewFileFeedbackRepo(storeDir)
	if err != nil {
		t.Fatalf("init feedback repo: %v", err)
	}

	r := newFeedbackTestRouter(t, feedbackRepo)
	resp := performRequest(r, http.MethodPost, "/api/feedback", `{
		"category":"broken",
		"source_surface":"event_page",
		"source_moment":"manual_footer",
		"viewport_class":"desktop"
	}`)
	if resp.Code != http.StatusInternalServerError {
		t.Fatalf("expected 500, got %d: %s", resp.Code, resp.Body.String())
	}
	if strings.Contains(strings.ToLower(resp.Body.String()), "open feedback store") {
		t.Fatalf("expected clean internal error, got %s", resp.Body.String())
	}
}

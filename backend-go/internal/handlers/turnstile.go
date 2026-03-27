package handlers

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"time"
)

const turnstileVerifyURL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"

type cloudflareTurnstileVerifier struct {
	secret string
	client *http.Client
}

type turnstileVerifyResponse struct {
	Success    bool     `json:"success"`
	ErrorCodes []string `json:"error-codes"`
	Action     string   `json:"action"`
	Hostname   string   `json:"hostname"`
}

func newCloudflareTurnstileVerifier(secret string) turnstileVerifier {
	trimmed := strings.TrimSpace(secret)
	if trimmed == "" {
		return nil
	}
	return &cloudflareTurnstileVerifier{
		secret: trimmed,
		client: &http.Client{Timeout: 5 * time.Second},
	}
}

func (v *cloudflareTurnstileVerifier) Verify(ctx context.Context, input turnstileVerificationInput) error {
	if strings.TrimSpace(input.Token) == "" {
		return errors.New("missing token")
	}
	form := url.Values{}
	form.Set("secret", v.secret)
	form.Set("response", input.Token)
	if strings.TrimSpace(input.RemoteIP) != "" {
		form.Set("remoteip", input.RemoteIP)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, turnstileVerifyURL, strings.NewReader(form.Encode()))
	if err != nil {
		return fmt.Errorf("build request: %w", err)
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	resp, err := v.client.Do(req)
	if err != nil {
		return fmt.Errorf("verify request failed: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("verify status %d", resp.StatusCode)
	}
	var parsed turnstileVerifyResponse
	if err := json.NewDecoder(resp.Body).Decode(&parsed); err != nil {
		return fmt.Errorf("decode response: %w", err)
	}
	if !parsed.Success {
		if len(parsed.ErrorCodes) > 0 {
			return fmt.Errorf("verification rejected: %s", strings.Join(parsed.ErrorCodes, ","))
		}
		return errors.New("verification rejected")
	}
	if expected := strings.TrimSpace(input.ExpectedAction); expected != "" && parsed.Action != "" && parsed.Action != expected {
		return fmt.Errorf("unexpected action %q", parsed.Action)
	}
	if expectedHost := strings.TrimSpace(input.ExpectedHostname); expectedHost != "" && parsed.Hostname != "" && !strings.EqualFold(parsed.Hostname, expectedHost) {
		return fmt.Errorf("unexpected hostname %q", parsed.Hostname)
	}
	return nil
}

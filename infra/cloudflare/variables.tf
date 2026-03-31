variable "zone_id" {
  description = "Cloudflare zone ID for whenwemeet.io."
  type        = string
}

variable "zone_name" {
  description = "Zone hostname used only for operator-facing docs/outputs."
  type        = string
  default     = "whenwemeet.io"
}

variable "enable_cloudflare_managed_waf" {
  description = "Enable the Cloudflare Managed Ruleset entrypoint."
  type        = bool
  default     = true
}

variable "enable_owasp_managed_waf" {
  description = "Enable the OWASP Core Ruleset entrypoint."
  type        = bool
  default     = true
}

variable "enable_bot_management" {
  description = "Enable Cloudflare bot protections for the zone."
  type        = bool
  default     = true
}

variable "enable_bot_fight_mode" {
  description = "Enable Bot Fight Mode / Super Bot Fight Mode when supported by the plan."
  type        = bool
  default     = true
}

variable "enable_bot_js" {
  description = "Enable JS detections to improve bot scoring."
  type        = bool
  default     = true
}

variable "create_requests_per_minute" {
  description = "Per-IP burst threshold for POST /api/events."
  type        = number
  default     = 6
}

variable "join_requests_per_minute" {
  description = "Per-IP burst threshold for POST /api/events/:slug/participants. Keep higher to tolerate NAT/shared Wi-Fi."
  type        = number
  default     = 90
}

variable "feedback_requests_per_minute" {
  description = "Per-IP burst threshold for POST /api/feedback."
  type        = number
  default     = 6
}

variable "long_poll_requests_per_minute" {
  description = "Per-IP burst threshold for GET /api/events/:slug/long-poll."
  type        = number
  default     = 180
}

variable "stream_requests_per_minute" {
  description = "Per-IP burst threshold for GET /api/events/:slug/stream reconnect attempts."
  type        = number
  default     = 60
}

variable "stream_mitigation_timeout_seconds" {
  description = "How long Cloudflare blocks stream/long-poll bursts after the threshold is exceeded."
  type        = number
  default     = 60
}

locals {
  cloudflare_managed_ruleset_id = "efb7b8c949ac4650a09736fc376e9aee"
  owasp_ruleset_id              = "4814384a9e5d4991b9815dcfc25d2f1f"

  managed_waf_rules = concat(
    var.enable_cloudflare_managed_waf ? [
      {
        ref         = "execute_cloudflare_managed_ruleset"
        description = "Execute Cloudflare Managed Ruleset"
        id          = local.cloudflare_managed_ruleset_id
      }
    ] : [],
    var.enable_owasp_managed_waf ? [
      {
        ref         = "execute_owasp_core_ruleset"
        description = "Execute OWASP Core Ruleset"
        id          = local.owasp_ruleset_id
      }
    ] : []
  )

  rate_limit_rules = [
    {
      ref                 = "whenwemeet_create_event"
      description         = "Protect POST /api/events from scripted poll creation"
      expression          = "(http.request.method eq \"POST\" and http.request.uri.path eq \"/api/events\")"
      action              = "managed_challenge"
      requests_per_period = var.create_requests_per_minute
      mitigation_timeout  = 0
    },
    {
      ref                 = "whenwemeet_join_event"
      description         = "Protect participant joins/votes on /api/events/:slug/participants"
      expression          = "(http.request.method eq \"POST\" and http.request.uri.path matches \"^/api/events/[^/]+/participants$\")"
      action              = "managed_challenge"
      requests_per_period = var.join_requests_per_minute
      mitigation_timeout  = 0
    },
    {
      ref                 = "whenwemeet_feedback"
      description         = "Protect POST /api/feedback from automated spam"
      expression          = "(http.request.method eq \"POST\" and http.request.uri.path eq \"/api/feedback\")"
      action              = "managed_challenge"
      requests_per_period = var.feedback_requests_per_minute
      mitigation_timeout  = 0
    },
    {
      ref                 = "whenwemeet_long_poll"
      description         = "Throttle abusive long-poll bursts on /api/events/:slug/long-poll"
      expression          = "(http.request.method eq \"GET\" and http.request.uri.path matches \"^/api/events/[^/]+/long-poll$\")"
      action              = "block"
      requests_per_period = var.long_poll_requests_per_minute
      mitigation_timeout  = var.stream_mitigation_timeout_seconds
    },
    {
      ref                 = "whenwemeet_stream"
      description         = "Throttle abusive SSE reconnect bursts on /api/events/:slug/stream"
      expression          = "(http.request.method eq \"GET\" and http.request.uri.path matches \"^/api/events/[^/]+/stream$\")"
      action              = "block"
      requests_per_period = var.stream_requests_per_minute
      mitigation_timeout  = var.stream_mitigation_timeout_seconds
    }
  ]
}

resource "cloudflare_ruleset" "managed_waf" {
  count       = length(local.managed_waf_rules) > 0 ? 1 : 0
  zone_id     = var.zone_id
  name        = "whenwemeet managed waf"
  description = "Managed WAF entrypoint for whenwemeet"
  kind        = "zone"
  phase       = "http_request_firewall_managed"

  rules = [
    for rule in local.managed_waf_rules : {
      ref         = rule.ref
      description = rule.description
      expression  = "true"
      action      = "execute"
      action_parameters = {
        id = rule.id
      }
    }
  ]
}

resource "cloudflare_ruleset" "rate_limits" {
  zone_id     = var.zone_id
  name        = "whenwemeet edge rate limits"
  description = "Challenge/block abusive request bursts before they reach origin"
  kind        = "zone"
  phase       = "http_ratelimit"

  rules = [
    for rule in local.rate_limit_rules : {
      ref         = rule.ref
      description = rule.description
      expression  = rule.expression
      action      = rule.action
      ratelimit = {
        characteristics     = ["cf.colo.id", "ip.src"]
        period              = 60
        requests_per_period = rule.requests_per_period
        mitigation_timeout  = rule.mitigation_timeout
      }
    }
  ]
}

resource "cloudflare_bot_management" "zone" {
  count      = var.enable_bot_management ? 1 : 0
  zone_id    = var.zone_id
  fight_mode = var.enable_bot_fight_mode
  enable_js  = var.enable_bot_js
}

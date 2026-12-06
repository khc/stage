resource "google_pubsub_topic" "events" {
  for_each = toset([local.agent_events_topic, local.platform_events_topic])
  name     = each.key
}

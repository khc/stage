output "extract_url" {
  value = module.platform.extract_url
}

output "service_url" {
  value = module.platform.service_url
}

output "agent_job_names" {
  value = module.platform.agent_job_names
}

output "agent_events_topic" {
  value = module.platform.agent_events_topic
}

output "platform_events_topic" {
  value = module.platform.platform_events_topic
}

output "deploy" {
  value = module.platform.deploy
}

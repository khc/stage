output "extract_url" {
  value = module.platform.extract_url
}

output "service_url" {
  value = module.platform.service_url
}

output "agent_services" {
  value       = module.platform.agent_services
  description = "Set this as AGENT_SERVICES for a service that runs on the host."
}

output "deploy" {
  value = module.platform.deploy
}

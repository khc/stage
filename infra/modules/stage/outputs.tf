output "extract_url" {
  value = google_cloud_run_v2_service.extract_service.uri
}

output "extract_name" {
  value = google_cloud_run_v2_service.extract_service.name
}

output "agent_events_topic" {
  value = google_pubsub_topic.events[local.agent_events_topic].name
}

output "service_url" {
  value = google_cloud_run_v2_service.control_service.uri
}

output "service_name" {
  value = google_cloud_run_v2_service.control_service.name
}

output "agent_job_names" {
  value = [for job in google_cloud_run_v2_job.agent_jobs : job.name]
}

output "platform_events_topic" {
  value = google_pubsub_topic.events[local.platform_events_topic].name
}

output "agent_service_urls" {
  value       = { for app, service in google_cloud_run_v2_service.agent_services : app => service.uri }
  description = "App name => URL of its agent service."
}

output "agent_services" {
  value       = jsonencode(local.agent_services)
  description = "The value of AGENT_SERVICES for an HTTP service that Terraform does not deploy (a service run on the host): job name => agent service URL."
}

output "deploy" {
  description = "What `task deploy-image` updates: each Cloud Run job and service with its image path (no tag). Terraform ignores their image after the first create."
  value = {
    project = var.project
    region  = var.region
    targets = concat(
      [for app, job in google_cloud_run_v2_job.agent_jobs : {
        kind  = "jobs"
        name  = job.name
        image = "${var.image_prefix}stage/${app}-agents"
      }],
      [for app, service in google_cloud_run_v2_service.agent_services : {
        kind  = "services"
        name  = service.name
        image = "${var.image_prefix}stage/${app}-agents"
      }],
      [
        {
          kind  = "services"
          name  = google_cloud_run_v2_service.extract_service.name
          image = "${var.image_prefix}stage/extract-service"
        },
        {
          kind  = "services"
          name  = google_cloud_run_v2_service.control_service.name
          image = "${var.image_prefix}stage/control-service"
        },
      ],
    )
  }
}

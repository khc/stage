# The quick host of an agent app: the job's image run as an HTTP service with the `serve` argument, on the
# same env and secrets as the job. It answers POST /run for the platform service (apps/control-service).
resource "google_cloud_run_v2_service" "agent_services" {
  for_each            = var.agent_service_apps
  name                = "stage--${each.key}-agents--svc-${var.env}"
  location            = var.region
  ingress             = var.agent_service_ingress
  deletion_protection = var.deletion_protection

  # The image is deployed by `task deploy-image`, not by Terraform: the
  # image below only seeds the first create, and later changes to it are ignored.
  lifecycle {
    ignore_changes = [
      template[0].containers[0].image,
      client,
      client_version,
    ]

    precondition {
      condition     = contains(var.agent_apps, each.key)
      error_message = "agent_service_apps entry ${each.key} is not in agent_apps."
    }
  }

  template {
    timeout                          = var.agent_service_timeout
    service_account                  = var.agent_service_account
    max_instance_request_concurrency = var.agent_service_concurrency

    scaling {
      min_instance_count = var.agent_service_scaling.min_instance_count
      max_instance_count = var.agent_service_scaling.max_instance_count
    }

    containers {
      image = "${var.image_prefix}stage/${each.key}-agents${local.image_sep}${var.image_tag}"
      args  = ["serve"]

      ports {
        container_port = 8080
      }

      resources {
        limits = {
          cpu    = var.agent_resources.cpu
          memory = var.agent_resources.memory
        }
      }

      dynamic "env" {
        for_each = nonsensitive(keys(local.job_env[each.key]))
        content {
          name  = env.value
          value = local.job_env[each.key][env.value]
        }
      }

      dynamic "env" {
        for_each = nonsensitive(keys(var.agent_secret_env))
        content {
          name = env.value
          value_source {
            secret_key_ref {
              secret  = var.agent_secret_env[env.value]
              version = "latest"
            }
          }
        }
      }
    }
  }
}

# Only the HTTP service's account may call an agent service. Without a named account the service runs as
# the default one, and the binding is left to the environment.
resource "google_cloud_run_v2_service_iam_member" "agent_services_invoker" {
  for_each = var.service_service_account == null ? toset([]) : var.agent_service_apps
  name     = google_cloud_run_v2_service.agent_services[each.key].name
  location = var.region
  role     = "roles/run.invoker"
  member   = "serviceAccount:${var.service_service_account}"
}

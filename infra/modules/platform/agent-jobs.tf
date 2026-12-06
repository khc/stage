# Runs are not safe to repeat, so tasks never retry (matches scripts/cloud-run-job.ts).
# Renamed from `agents` to match `agent_services`; keeps existing state, instances move with it.
moved {
  from = google_cloud_run_v2_job.agents
  to   = google_cloud_run_v2_job.agent_jobs
}

resource "google_cloud_run_v2_job" "agent_jobs" {
  for_each            = var.agent_apps
  name                = "stage--${each.key}-agents--job-${var.env}"
  location            = var.region
  deletion_protection = var.deletion_protection

  # The image is deployed by `task deploy-image`, not by Terraform: the
  # image below only seeds the first create, and later changes to it are ignored.
  lifecycle {
    ignore_changes = [
      template[0].template[0].containers[0].image,
      client,
      client_version,
    ]
  }

  template {
    template {
      max_retries     = 0
      timeout         = var.agent_timeout
      service_account = var.agent_service_account

      containers {
        image = "${var.image_prefix}stage/${each.key}-agents${local.image_sep}${var.image_tag}"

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
}

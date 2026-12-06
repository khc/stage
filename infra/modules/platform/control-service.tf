# The Elysia HTTP service (apps/control-service). The image listens on 0.0.0.0:3000.
moved {
  from = google_cloud_run_v2_service.service
  to   = google_cloud_run_v2_service.control_service
}

# Chained: `service[0]` becomes `control_service[0]`, then loses its index (no count any more).
moved {
  from = google_cloud_run_v2_service.control_service[0]
  to   = google_cloud_run_v2_service.control_service
}

resource "google_cloud_run_v2_service" "control_service" {
  name                = "stage--control-service--svc-${var.env}"
  location            = var.region
  ingress             = var.service_ingress
  deletion_protection = var.deletion_protection

  # The image is deployed by `task deploy-image`, not by Terraform: the
  # image below only seeds the first create, and later changes to it are ignored.
  lifecycle {
    ignore_changes = [
      template[0].containers[0].image,
      client,
      client_version,
    ]
  }

  template {
    timeout         = var.service_timeout
    service_account = var.service_service_account

    scaling {
      min_instance_count = var.service_scaling.min_instance_count
      max_instance_count = var.service_scaling.max_instance_count
    }

    dynamic "vpc_access" {
      for_each = var.service_vpc_access == null ? [] : [var.service_vpc_access]
      content {
        connector = vpc_access.value.connector
        egress    = vpc_access.value.egress
        dynamic "network_interfaces" {
          for_each = vpc_access.value.network != null || vpc_access.value.subnetwork != null ? [vpc_access.value] : []
          content {
            network    = network_interfaces.value.network
            subnetwork = network_interfaces.value.subnetwork
          }
        }
      }
    }

    containers {
      image = "${var.image_prefix}stage/control-service${local.image_sep}${var.image_tag}"

      ports {
        container_port = 3000
      }

      resources {
        cpu_idle = var.service_cpu_idle
        limits = {
          cpu    = var.service_resources.cpu
          memory = var.service_resources.memory
        }
      }

      dynamic "env" {
        for_each = nonsensitive(keys(local.service_env))
        content {
          name  = env.value
          value = local.service_env[env.value]
        }
      }

      dynamic "env" {
        for_each = nonsensitive(keys(var.service_secret_env))
        content {
          name = env.value
          value_source {
            secret_key_ref {
              secret  = var.service_secret_env[env.value]
              version = "latest"
            }
          }
        }
      }
    }
  }
}

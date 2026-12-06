moved {
  from = google_cloud_run_v2_service.extract
  to   = google_cloud_run_v2_service.extract_service
}

resource "google_cloud_run_v2_service" "extract_service" {
  name                = "stage--extract-service--svc-${var.env}"
  location            = var.region
  ingress             = var.extract_ingress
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
    timeout         = var.extract_timeout
    service_account = var.extract_service_account

    scaling {
      min_instance_count = var.extract_scaling.min_instance_count
      max_instance_count = var.extract_scaling.max_instance_count
    }

    containers {
      image = "${var.image_prefix}stage/extract-service${local.image_sep}${var.image_tag}"

      ports {
        container_port = 8080
      }

      resources {
        limits = {
          cpu    = var.extract_resources.cpu
          memory = var.extract_resources.memory
        }
      }

      dynamic "env" {
        for_each = nonsensitive(keys(var.extract_env))
        content {
          name  = env.value
          value = var.extract_env[env.value]
        }
      }

      dynamic "env" {
        for_each = nonsensitive(keys(var.extract_secret_env))
        content {
          name = env.value
          value_source {
            secret_key_ref {
              secret  = var.extract_secret_env[env.value]
              version = "latest"
            }
          }
        }
      }
    }
  }
}

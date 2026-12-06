locals {
  image_sep             = startswith(var.image_tag, "sha256:") ? "@" : ":"
  agent_events_topic    = "stage--${var.agent_events_topic}--ps-${var.env}"
  platform_events_topic = "stage--${var.platform_events_topic}--ps-${var.env}"

  agent_env = merge(
    {
      GOOGLE_CLOUD_PROJECT = var.project
      PUBSUB_TOPIC         = local.agent_events_topic
    },
    var.agent_env,
    var.agent_model == null ? {} : { AGENT_MODEL = var.agent_model },
    var.use_vertexai == null ? {} : { GOOGLE_GENAI_USE_VERTEXAI = var.use_vertexai },
  )

  # agent_env for every job, plus what only that app's job needs (such as its own API keys). An app with
  # an agent service also sets AGENT_QUICK, so its agents register the `quick` mode (see registerMain).
  job_env = {
    for app in var.agent_apps : app => merge(
      local.agent_env,
      lookup(var.agent_app_env, app, {}),
      contains(var.agent_service_apps, app) ? { AGENT_QUICK = "true" } : {},
    )
  }

  # Job name => URL of its agent service: the platform service's AGENT_SERVICES.
  agent_services = {
    for app, service in google_cloud_run_v2_service.agent_services :
    "stage--${app}-agents--job-${var.env}" => service.uri
  }

  service_env = merge(
    {
      GCP_PROJECT           = var.project
      GCP_REGION            = var.region
      GOOGLE_CLOUD_PROJECT  = var.project
      EXTRACT_URL           = google_cloud_run_v2_service.extract_service.uri
      PUBSUB_TOPIC          = local.agent_events_topic
      PLATFORM_EVENTS_TOPIC = local.platform_events_topic
    },
    var.set_extract_audience ? { EXTRACT_AUDIENCE = google_cloud_run_v2_service.extract_service.uri } : {},
    length(local.agent_services) > 0 ? { AGENT_SERVICES = jsonencode(local.agent_services) } : {},
    var.set_agent_services_audience ? { AGENT_SERVICES_ID_TOKEN = "true" } : {},
    var.service_env,
  )
}

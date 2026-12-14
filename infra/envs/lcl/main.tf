# Records the rename of the `stage` module call in existing state. Remove once every state has been applied.
moved {
  from = module.stage
  to   = module.platform
}

locals {
  # Host processes reach MLflow at localhost/127.0.0.1; containers in Floci reach the host through
  # host.docker.internal, so rewrite loopback OTLP endpoints for the containerized jobs and services.
  container_otel_env = {
    for k, v in var.otel_env : k => (
      endswith(k, "_ENDPOINT")
      ? replace(replace(v, "://localhost:", "://host.docker.internal:"), "://127.0.0.1:", "://host.docker.internal:")
      : v
    )
  }
}

module "platform" {
  source = "../../modules/platform"

  project               = var.project
  region                = var.region
  env                   = "lcl"
  agent_apps            = var.agent_apps
  agent_events_topic    = var.agent_events_topic
  platform_events_topic = var.platform_events_topic
  agent_model           = var.agent_model
  use_vertexai          = var.use_vertexai
  deletion_protection   = false
  extract_ingress       = "INGRESS_TRAFFIC_ALL"
  # PDF extraction needs more than the 512Mi default; the container was OOM-killed on a PDF.
  extract_resources = { memory = "2Gi" }
  service_ingress   = "INGRESS_TRAFFIC_ALL"
  # Quick hosts: each agent image also runs as a service. Floci has no IAM, so ingress is open here.
  agent_service_apps    = var.agent_service_apps
  agent_service_ingress = "INGRESS_TRAFFIC_ALL"

  service_env = merge(local.container_otel_env, {
    # Required by the service; the open state is a choice, and `*` is the local one.
    AGENT_JOBS              = "*"
    FIRESTORE_EMULATOR_HOST = var.emulator_host
    PUBSUB_EMULATOR_HOST    = var.emulator_host
    CLOUD_RUN_EMULATOR_HOST = var.emulator_host
  })

  extract_env = local.container_otel_env

  agent_env = merge(local.container_otel_env, {
    FIRESTORE_EMULATOR_HOST = var.emulator_host
    PUBSUB_EMULATOR_HOST    = var.emulator_host
    GEMINI_API_KEY          = var.gemini_api_key
  })

  # Only the knowledge job gets the Qdrant and embedding settings, keys included.
  agent_app_env = {
    # The domu job reads the household server's GraphQL endpoint; without a URL it gets nothing and says so.
    domu = var.domu_graphql_url == null ? {} : merge(
      { DOMU_GRAPHQL_URL = var.domu_graphql_url },
      var.domu_graphql_api_key == null ? {} : { DOMU_GRAPHQL_API_KEY = var.domu_graphql_api_key },
    )
    # The orchestrator reaches the other agents over A2A at the service's gateway. It is the one job that
    # needs JOB_NAME at run time, to leave itself out of the agents it offers; the gateway is plain http
    # on a non-loopback host, which ADK accepts only when told to.
    orchestrator = {
      GATEWAY_URL            = var.gateway_url
      GATEWAY_ALLOW_INSECURE = "true"
      JOB_NAME               = "stage--orchestrator-agents--job-lcl"
    }
    knowledge = merge(
      var.knowledge_env,
      var.rerank_url == null ? {} : { RERANK_URL = var.rerank_url },
      {
        QDRANT_URL        = var.qdrant_url
        QDRANT_COLLECTION = var.qdrant_collection
        EMBEDDING_URL     = var.embedding_url
        NEO4J_URL         = var.neo4j_url
        NEO4J_DATABASE    = var.neo4j_database
        # The knowledge agent's imdb-assistant reads the IMDb tables as the read-only role.
        IMDB_DATABASE_URL = "postgres://imdb_reader:${urlencode(var.imdb_reader_password)}@${var.imdb_db_host}:5432/imdb"
        # ... and its teryt-assistant the TERYT tables as teryt_reader.
        TERYT_DATABASE_URL = "postgres://teryt_reader:${urlencode(var.teryt_reader_password)}@${var.teryt_db_host}:5432/teryt"
      },
    )
  }
}

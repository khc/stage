# --- platform ---

variable "project" {
  type    = string
  default = "floci-local"
}

variable "region" {
  type    = string
  default = "us-central1"
}

variable "emulator_url" {
  type        = string
  default     = "http://localhost:4588"
  description = "Floci GCP base URL."
}

variable "emulator_host" {
  type        = string
  default     = "floci-gcp:4588"
  description = "host:port the jobs use to reach Floci from inside Docker."
}

variable "gemini_api_key" {
  type        = string
  sensitive   = true
  description = "Plain env value on the Floci jobs (and so in local state): use a throwaway key. Set TF_VAR_gemini_api_key."
}

variable "agent_apps" {
  type    = set(string)
  default = ["generic", "poet", "knowledge", "orchestrator", "domu"]
}

variable "agent_service_apps" {
  type        = set(string)
  default     = ["generic", "poet", "knowledge", "orchestrator"]
  description = "The agent apps that also run as a quick service in Floci (a subset of agent_apps). Set AGENT_SERVICES for the service from the agent_services output."
}

variable "gateway_url" {
  type        = string
  default     = "http://host.docker.internal:3000"
  description = "Base URL of the stage service (its A2A gateway) as the orchestrator job container reaches it. The service on the host must listen on 0.0.0.0 (HOST=0.0.0.0)."
}

variable "agent_events_topic" {
  type    = string
  default = "agent-events"
}

variable "platform_events_topic" {
  type    = string
  default = "platform-events"
}

variable "agent_model" {
  type    = string
  default = null
}

variable "otel_env" {
  type        = map(string)
  default     = {}
  sensitive   = true
  description = "OTEL_* variables for the agent jobs and services; task tf:apply fills it from .env and rewrites loopback endpoints to host.docker.internal."
}

variable "use_vertexai" {
  type    = string
  default = null
}

# --- knowledge job ---

variable "qdrant_url" {
  type        = string
  default     = "http://host.docker.internal:6333"
  description = "Qdrant as the knowledge agent's job container reaches it (the compose port published on the host)."
}

variable "qdrant_collection" {
  type        = string
  default     = "docs"
  description = "Collection the knowledge agent searches; pinned so a QDRANT_COLLECTION in .env does not redirect it."
}

variable "embedding_url" {
  type        = string
  default     = "http://host.docker.internal:8000"
  description = "OpenAI-compatible embeddings server (oMLX on the host) as the job container reaches it."
}

variable "rerank_url" {
  type        = string
  default     = null
  description = "Optional reranker server base URL as the job container reaches it; unset falls back to embedding_url."
}

variable "knowledge_env" {
  type        = map(string)
  default     = {}
  sensitive   = true
  description = "QDRANT_API_KEY, EMBEDDING_MODEL, EMBEDDING_API_KEY, EMBEDDING_QUERY_PREFIX, RERANK_MODEL, RERANK_API_KEY, NEO4J_USER, NEO4J_PASSWORD and EXA_API_KEY for the knowledge job. task tf:apply fills it from .env."
}

variable "domu_graphql_url" {
  type        = string
  default     = null
  description = "The domu server's GraphQL endpoint as the domu job container reaches it, e.g. http://host.docker.internal:<port>/api/graphql (the server must listen on 0.0.0.0). Unset leaves the job without it, and it answers graphql_not_configured. task tf:apply reads DOMU_GRAPHQL_URL from .env."
}

variable "domu_graphql_api_key" {
  type        = string
  default     = null
  sensitive   = true
  description = "domu's GRAPHQL_API_KEY, sent as a bearer token. A plain env value on the Floci job (and so in local state): use a throwaway key. task tf:apply reads DOMU_GRAPHQL_API_KEY from .env."
}

variable "neo4j_url" {
  type        = string
  default     = "http://host.docker.internal:7474"
  description = "Neo4j HTTP base URL as the knowledge agent's job container reaches it."
}

variable "neo4j_database" {
  type        = string
  default     = "neo4j"
  description = "Neo4j database name queried by the knowledge agent."
}

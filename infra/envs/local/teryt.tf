variable "teryt_db_password" {
  type        = string
  default     = "teryt-local"
  sensitive   = true
  description = "Password of the teryt user on the local Cloud SQL instance (Floci runs a throwaway Postgres container; set TF_VAR_teryt_db_password to change it)."
}

variable "teryt_reader_password" {
  type        = string
  default     = "teryt-reader-local"
  sensitive   = true
  description = "Password of the read-only teryt_reader user (a throwaway local value; set TF_VAR_teryt_reader_password to change it)."
}

variable "teryt_db_host" {
  type        = string
  default     = "floci-gcp-cloudsql-floci-local-stage--teryt--db-lcl"
  description = "Host of the teryt Cloud SQL instance as the job containers reach it: the name of the Postgres container Floci runs for it (the same default as --container in scripts/teryt-load.ts), on the compose network. The knowledge job reads it (TERYT_DATABASE_URL)."
}

# PostgreSQL for the TERYT register (schema in data/schemas/teryt.sql). Cloud SQL is emulated by
# Floci, which runs a Postgres container for the instance, so this exists only in the local env; the
# GCP environments get theirs from modules/gcp/cloud-sql (called by modules/gcp/foundation).
resource "google_sql_database_instance" "teryt" {
  name                = "stage--teryt--db-lcl"
  region              = var.region
  database_version    = "POSTGRES_17"
  deletion_protection = false

  settings {
    tier = "db-f1-micro"
  }
}

# No google_sql_database, for the reason given in imdb.tf: scripts/teryt-load.ts creates the database
# (owned by teryt) in the instance.

# data/schemas/teryt-access.sql (applied by scripts/teryt-load.ts) limits this role to SELECT.
resource "google_sql_user" "teryt_reader" {
  name     = "teryt_reader"
  instance = google_sql_database_instance.teryt.name
  password = var.teryt_reader_password
}

resource "google_sql_user" "teryt" {
  name     = "teryt"
  instance = google_sql_database_instance.teryt.name
  password = var.teryt_db_password
}

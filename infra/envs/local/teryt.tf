# PostgreSQL for the TERYT register (schema in data/schemas/teryt.sql). Cloud SQL is emulated by
# Floci, which runs a Postgres container for the instance, so this exists only in the local env; the
# GCP environments get theirs from modules/gcp-cloud-sql (called by modules/gcp-foundation).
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

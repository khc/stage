# A PostgreSQL Cloud SQL instance with one database, a role that loads the data and a read-only role. The instance
# has a public address but no authorized network, so it takes connections only through the Cloud SQL
# connectors (Auth Proxy, language connectors); every connection must use TLS. The roles' grants are
# applied by the loader of the data (data/schemas/<db>-access.sql), not here.
resource "google_sql_database_instance" "this" {
  name                = "stage--${replace(var.db_name, "_", "-")}--db-${var.env}"
  project             = var.project
  region              = var.region
  database_version    = "POSTGRES_17"
  deletion_protection = var.deletion_protection

  settings {
    tier                        = var.tier
    edition                     = "ENTERPRISE"
    deletion_protection_enabled = var.deletion_protection

    ip_configuration {
      ipv4_enabled = true
      ssl_mode     = "ENCRYPTED_ONLY"
    }

    backup_configuration {
      enabled                        = var.backups
      point_in_time_recovery_enabled = var.backups
    }
  }
}

resource "google_sql_database" "this" {
  name     = var.db_name
  project  = var.project
  instance = google_sql_database_instance.this.name
}

resource "google_sql_user" "loader" {
  name     = var.db_name
  project  = var.project
  instance = google_sql_database_instance.this.name
  password = var.db_password
}

resource "google_sql_user" "reader" {
  name     = "${var.db_name}_reader"
  project  = var.project
  instance = google_sql_database_instance.this.name
  password = var.reader_password
}

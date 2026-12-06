module "foundation" {
  source = "../../../../modules/gcp-foundation"

  project               = var.project
  region                = var.region
  environment           = "prd"
  subnet_cidr           = var.subnet_cidr
  manage_firestore      = var.manage_firestore
  firestore_database_id = var.firestore_database_id

  teryt_db_tier         = var.teryt_db_tier
  teryt_db_backups      = var.teryt_db_backups
  teryt_db_password     = var.teryt_db_password
  teryt_reader_password = var.teryt_reader_password
}

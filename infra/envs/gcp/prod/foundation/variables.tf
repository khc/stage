variable "project" {
  type = string
}

variable "region" {
  type    = string
  default = "us-central1"
}

variable "subnet_cidr" {
  type    = string
  default = "10.9.0.0/24"
}

variable "manage_firestore" {
  type    = bool
  default = true
}

variable "firestore_database_id" {
  type    = string
  default = "(default)"
}

variable "teryt_db_tier" {
  type    = string
  default = "db-f1-micro"
}

variable "teryt_db_backups" {
  type    = bool
  default = false
}

# Sensitive and without a default: set TF_VAR_teryt_db_password and TF_VAR_teryt_reader_password in
# the environment, not in terraform.tfvars.
variable "teryt_db_password" {
  type      = string
  sensitive = true
}

variable "teryt_reader_password" {
  type      = string
  sensitive = true
}

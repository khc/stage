variable "project" {
  type = string
}

variable "region" {
  type    = string
  default = "us-central1"

  validation {
    condition     = can(regex("^[a-z]+-[a-z]+[0-9]+$", var.region))
    error_message = "region must be a valid GCP region name (e.g. us-central1)."
  }
}

variable "environment" {
  type        = string
  description = "3-letter environment identifier (lcl, dev, uat, stg, prd) used to namespace resources."

  validation {
    condition     = contains(["lcl", "dev", "uat", "stg", "prd"], var.environment)
    error_message = "environment must be one of: lcl, dev, uat, stg, prd."
  }
}

variable "subnet_cidr" {
  type        = string
  default     = "10.8.0.0/24"
  description = "Primary IPv4 CIDR range for the Cloud Run Direct VPC egress subnet."
}

variable "manage_firestore" {
  type        = bool
  default     = true
  description = "Create the Firestore database for this environment (set false only if reusing an existing database in a shared project)."
}

variable "firestore_database_id" {
  type        = string
  default     = "(default)"
  description = "Firestore database name."
}

variable "teryt_db_tier" {
  type        = string
  default     = "db-f1-micro"
  description = "Machine type of the TERYT Cloud SQL instance."
}

variable "teryt_db_backups" {
  type        = bool
  default     = false
  description = "Automated backups and point-in-time recovery for the TERYT Cloud SQL instance."
}

variable "teryt_db_password" {
  type        = string
  sensitive   = true
  description = "Password of the teryt role on the TERYT Cloud SQL instance (it ends up in the Terraform state)."
}

variable "teryt_reader_password" {
  type        = string
  sensitive   = true
  description = "Password of the read-only teryt_reader role on the TERYT Cloud SQL instance (it ends up in the Terraform state)."
}

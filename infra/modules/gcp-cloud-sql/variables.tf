variable "project" {
  type = string
}

variable "region" {
  type    = string
  default = "us-central1"
}

variable "env" {
  type        = string
  description = "3-letter environment identifier (dev, uat, stg, prd) used to namespace the instance."

  validation {
    condition     = contains(["dev", "uat", "stg", "prd"], var.env)
    error_message = "env must be one of: dev, uat, stg, prd (lcl runs on Floci, see infra/envs/local)."
  }
}

variable "db_name" {
  type        = string
  description = "Name of the database and the {db} part of the instance name stage--{db}--db-{env} (underscores become hyphens). A role of this name is created for loading the data."

  validation {
    condition     = can(regex("^[a-z][a-z0-9_]{0,40}$", var.db_name))
    error_message = "db_name must be snake_case, start with a letter and be at most 41 characters."
  }
}

variable "tier" {
  type        = string
  default     = "db-f1-micro"
  description = "Machine type. Shared-core and custom tiers are valid only in the ENTERPRISE edition, which this module sets."
}

variable "backups" {
  type        = bool
  default     = false
  description = "Automated backups and point-in-time recovery."
}

variable "deletion_protection" {
  type        = bool
  default     = true
  description = "Refuse to destroy the instance (a Terraform-level guard) and enable the Cloud SQL deletion protection."
}

variable "db_password" {
  type        = string
  sensitive   = true
  description = "Password of the role {db_name}, which loads the data. It ends up in the Terraform state."
}

variable "reader_password" {
  type        = string
  sensitive   = true
  description = "Password of the read-only role ({db_name}_reader). It ends up in the Terraform state."
}

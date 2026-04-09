variable "project_id" {
  description = "Google Cloud project ID."
  type        = string
}

variable "region" {
  description = "GCP region for static IP."
  type        = string
  default     = "us-central1"
}

variable "zone" {
  description = "GCP zone for VM."
  type        = string
  default     = "us-central1-a"
}

variable "project_name" {
  description = "Short project name used in resource names and labels."
  type        = string
  default     = "whenwemeet"
}

variable "machine_type" {
  description = "Compute Engine machine type."
  type        = string
  default     = "e2-standard-2"
}

variable "root_disk_gb" {
  description = "Root disk size in GB."
  type        = number
  default     = 20
}

variable "network_name" {
  description = "VPC network name."
  type        = string
  default     = "default"
}

variable "allowed_ssh_cidr" {
  description = "CIDR allowed to SSH into the VM."
  type        = string
}

variable "allowed_web_cidrs" {
  description = "CIDRs allowed to reach ports 80/443 on the origin. Use Cloudflare IPs or keep 0.0.0.0/0 temporarily."
  type        = list(string)
  default     = ["0.0.0.0/0"]
}

variable "ssh_username" {
  description = "Linux username for SSH access."
  type        = string
  default     = "ubuntu"
}

variable "ssh_public_key" {
  description = "SSH public key content."
  type        = string
}

variable "app_root" {
  description = "Application root directory on VM."
  type        = string
  default     = "/opt/whenwemeet"
}

variable "enable_cloud_sql" {
  description = "Provision a private-IP Cloud SQL for PostgreSQL instance for production use."
  type        = bool
  default     = false
}

variable "cloud_sql_instance_tier" {
  description = "Cloud SQL machine tier, for example db-f1-micro or db-custom-1-3840."
  type        = string
  default     = "db-f1-micro"
}

variable "cloud_sql_disk_size_gb" {
  description = "Cloud SQL storage size in GB."
  type        = number
  default     = 10
}

variable "cloud_sql_database_version" {
  description = "Cloud SQL PostgreSQL major version."
  type        = string
  default     = "POSTGRES_16"
}

variable "cloud_sql_availability_type" {
  description = "Cloud SQL availability type."
  type        = string
  default     = "ZONAL"
}

variable "cloud_sql_deletion_protection" {
  description = "Prevent accidental Cloud SQL deletion."
  type        = bool
  default     = true
}

variable "cloud_sql_backup_enabled" {
  description = "Enable automated Cloud SQL backups."
  type        = bool
  default     = true
}

variable "cloud_sql_backup_start_time" {
  description = "Cloud SQL backup start time in UTC HH:MM format."
  type        = string
  default     = "03:00"
}

variable "cloud_sql_database_name" {
  description = "Application database name created inside Cloud SQL."
  type        = string
  default     = "whenwemeet"
}

variable "cloud_sql_user_name" {
  description = "Application database username."
  type        = string
  default     = "whenwemeet"
}

variable "cloud_sql_user_password" {
  description = "Optional application database password. Leave empty to auto-generate."
  type        = string
  default     = ""
  sensitive   = true
}

variable "cloud_sql_private_ip_prefix_length" {
  description = "Prefix length for the private service access range reserved for Cloud SQL."
  type        = number
  default     = 16
}

variable "extra_labels" {
  description = "Extra labels to attach to resources."
  type        = map(string)
  default     = {}
}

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
  default     = "e2-micro"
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

variable "extra_labels" {
  description = "Extra labels to attach to resources."
  type        = map(string)
  default     = {}
}

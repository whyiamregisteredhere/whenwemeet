variable "aws_region" {
  description = "AWS region for the VM."
  type        = string
  default     = "us-east-1"
}

variable "project_name" {
  description = "Short project name used in resource names."
  type        = string
  default     = "timematch"
}

variable "instance_type" {
  description = "EC2 instance type. Keep micro for free-tier usage."
  type        = string
  default     = "t3.micro"
}

variable "root_volume_gb" {
  description = "Root volume size in GB."
  type        = number
  default     = 20
}

variable "allowed_ssh_cidr" {
  description = "CIDR allowed to SSH into the VM."
  type        = string
}

variable "ssh_public_key" {
  description = "SSH public key contents for EC2 key pair."
  type        = string
}

variable "extra_tags" {
  description = "Extra tags for all resources."
  type        = map(string)
  default     = {}
}

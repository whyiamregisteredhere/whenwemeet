output "instance_name" {
  description = "Compute instance name."
  value       = google_compute_instance.app.name
}

output "zone" {
  description = "Compute instance zone."
  value       = google_compute_instance.app.zone
}

output "public_ip" {
  description = "Static external IPv4 address."
  value       = google_compute_address.app.address
}

output "ssh_user" {
  description = "SSH username for deployment."
  value       = var.ssh_username
}

output "ssh_command" {
  description = "SSH command for the provisioned VM."
  value       = "ssh ${var.ssh_username}@${google_compute_address.app.address}"
}

output "cloud_sql_enabled" {
  description = "Whether Cloud SQL provisioning is enabled."
  value       = var.enable_cloud_sql
}

output "cloud_sql_instance_name" {
  description = "Cloud SQL instance name."
  value       = var.enable_cloud_sql ? one(google_sql_database_instance.postgres[*].name) : null
}

output "cloud_sql_private_ip" {
  description = "Private IP address of the Cloud SQL instance."
  value       = var.enable_cloud_sql ? one(google_sql_database_instance.postgres[*].private_ip_address) : null
}

output "cloud_sql_database_name" {
  description = "Application database name."
  value       = var.cloud_sql_database_name
}

output "cloud_sql_user_name" {
  description = "Application database username."
  value       = var.cloud_sql_user_name
}

output "cloud_sql_user_password" {
  description = "Application database password."
  value       = var.enable_cloud_sql ? local.db_password : null
  sensitive   = true
}

output "cloud_sql_database_url" {
  description = "DATABASE_URL value for the Go API over the Cloud SQL private IP."
  value       = var.enable_cloud_sql ? "postgres://${var.cloud_sql_user_name}:${local.db_password}@${google_sql_database_instance.postgres[0].private_ip_address}:5432/${var.cloud_sql_database_name}?sslmode=disable" : null
  sensitive   = true
}

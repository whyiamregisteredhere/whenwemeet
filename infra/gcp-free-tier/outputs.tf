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

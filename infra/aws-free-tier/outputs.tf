output "instance_id" {
  description = "EC2 instance id."
  value       = aws_instance.app.id
}

output "public_ip" {
  description = "Elastic IP for the application server."
  value       = aws_eip.app.public_ip
}

output "public_dns" {
  description = "Public DNS for the EC2 instance."
  value       = aws_instance.app.public_dns
}

output "ssh_command" {
  description = "SSH command for the provisioned VM."
  value       = "ssh ubuntu@${aws_eip.app.public_ip}"
}

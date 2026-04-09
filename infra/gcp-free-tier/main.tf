locals {
  resource_prefix = substr(replace(replace(lower(var.project_name), "_", "-"), " ", "-"), 0, 40)
  instance_tag    = "${local.resource_prefix}-app"
  db_password     = var.enable_cloud_sql ? (trimspace(var.cloud_sql_user_password) != "" ? trimspace(var.cloud_sql_user_password) : one(random_password.cloud_sql_app_user[*].result)) : null
  labels = merge(
    {
      project    = local.resource_prefix
      managed_by = "terraform"
      stack      = "production"
    },
    var.extra_labels
  )
}

data "google_compute_network" "selected" {
  name    = var.network_name
  project = var.project_id
}

data "google_compute_image" "ubuntu_2204" {
  family  = "ubuntu-2204-lts"
  project = "ubuntu-os-cloud"
}

resource "google_project_service" "sqladmin" {
  count   = var.enable_cloud_sql ? 1 : 0
  project = var.project_id
  service = "sqladmin.googleapis.com"
}

resource "google_project_service" "servicenetworking" {
  count   = var.enable_cloud_sql ? 1 : 0
  project = var.project_id
  service = "servicenetworking.googleapis.com"
}

resource "google_compute_address" "app" {
  name         = "${local.resource_prefix}-ip"
  address_type = "EXTERNAL"
  region       = var.region
  labels       = local.labels
}

resource "google_compute_firewall" "ssh" {
  name    = "${local.resource_prefix}-fw-ssh"
  network = data.google_compute_network.selected.self_link
  project = var.project_id

  direction = "INGRESS"
  priority  = 1000

  allow {
    protocol = "tcp"
    ports    = ["22"]
  }

  source_ranges = [var.allowed_ssh_cidr]
  target_tags   = [local.instance_tag]
}

resource "google_compute_firewall" "web" {
  name    = "${local.resource_prefix}-fw-web"
  network = data.google_compute_network.selected.self_link
  project = var.project_id

  direction = "INGRESS"
  priority  = 1000

  allow {
    protocol = "tcp"
    ports    = ["80", "443"]
  }

  source_ranges = var.allowed_web_cidrs
  target_tags   = [local.instance_tag]
}

resource "google_compute_instance" "app" {
  name                      = "${local.resource_prefix}-vm"
  machine_type              = var.machine_type
  zone                      = var.zone
  project                   = var.project_id
  allow_stopping_for_update = true
  tags                      = [local.instance_tag]
  labels                    = local.labels

  boot_disk {
    initialize_params {
      image = data.google_compute_image.ubuntu_2204.self_link
      size  = var.root_disk_gb
      type  = "pd-balanced"
    }
  }

  network_interface {
    network = data.google_compute_network.selected.self_link
    access_config {
      nat_ip = google_compute_address.app.address
    }
  }

  metadata = {
    ssh-keys = "${var.ssh_username}:${trimspace(var.ssh_public_key)}"
  }

  metadata_startup_script = templatefile("${path.module}/startup.sh.tmpl", {
    ssh_username = var.ssh_username
    app_root     = var.app_root
  })

  service_account {
    scopes = [
      "https://www.googleapis.com/auth/logging.write",
      "https://www.googleapis.com/auth/monitoring.write"
    ]
  }
}

resource "google_compute_global_address" "cloud_sql_private_range" {
  count         = var.enable_cloud_sql ? 1 : 0
  name          = "${local.resource_prefix}-sql-range"
  project       = var.project_id
  purpose       = "VPC_PEERING"
  address_type  = "INTERNAL"
  prefix_length = var.cloud_sql_private_ip_prefix_length
  network       = data.google_compute_network.selected.self_link
}

resource "google_service_networking_connection" "cloud_sql_private_vpc" {
  count                   = var.enable_cloud_sql ? 1 : 0
  network                 = data.google_compute_network.selected.self_link
  service                 = "servicenetworking.googleapis.com"
  reserved_peering_ranges = [google_compute_global_address.cloud_sql_private_range[0].name]

  depends_on = [
    google_project_service.servicenetworking,
  ]
}

resource "random_password" "cloud_sql_app_user" {
  count   = var.enable_cloud_sql && trimspace(var.cloud_sql_user_password) == "" ? 1 : 0
  length  = 32
  special = false
}

resource "google_sql_database_instance" "postgres" {
  count               = var.enable_cloud_sql ? 1 : 0
  name                = "${local.resource_prefix}-postgres"
  project             = var.project_id
  region              = var.region
  database_version    = var.cloud_sql_database_version
  deletion_protection = var.cloud_sql_deletion_protection

  settings {
    tier              = var.cloud_sql_instance_tier
    availability_type = var.cloud_sql_availability_type
    disk_size         = var.cloud_sql_disk_size_gb
    disk_type         = "PD_SSD"

    ip_configuration {
      ipv4_enabled                                  = false
      private_network                               = data.google_compute_network.selected.self_link
      enable_private_path_for_google_cloud_services = true
    }

    backup_configuration {
      enabled    = var.cloud_sql_backup_enabled
      start_time = var.cloud_sql_backup_start_time
    }
  }

  depends_on = [
    google_project_service.sqladmin,
    google_service_networking_connection.cloud_sql_private_vpc,
  ]
}

resource "google_sql_database" "app" {
  count    = var.enable_cloud_sql ? 1 : 0
  project  = var.project_id
  name     = var.cloud_sql_database_name
  instance = google_sql_database_instance.postgres[0].name
}

resource "google_sql_user" "app" {
  count    = var.enable_cloud_sql ? 1 : 0
  project  = var.project_id
  name     = var.cloud_sql_user_name
  instance = google_sql_database_instance.postgres[0].name
  password = local.db_password
}

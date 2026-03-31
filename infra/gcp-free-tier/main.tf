locals {
  resource_prefix = substr(replace(replace(lower(var.project_name), "_", "-"), " ", "-"), 0, 40)
  instance_tag    = "${local.resource_prefix}-app"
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

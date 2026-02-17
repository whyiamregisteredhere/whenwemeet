#!/usr/bin/env bash
set -euxo pipefail

export DEBIAN_FRONTEND=noninteractive

apt-get update
apt-get install -y docker.io docker-compose-plugin ca-certificates curl

systemctl enable --now docker
usermod -aG docker ubuntu

mkdir -p /opt/timematch/releases
mkdir -p /opt/timematch/shared
chown -R ubuntu:ubuntu /opt/timematch

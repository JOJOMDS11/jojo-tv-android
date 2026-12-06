#!/usr/bin/env bash
set -euo pipefail
# @napi-rs/canvas instala binários nativos via pacote NPM; sem apt-get.
npm ci --include=dev

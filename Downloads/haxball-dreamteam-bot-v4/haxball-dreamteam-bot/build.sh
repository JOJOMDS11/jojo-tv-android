#!/bin/bash

echo "🔨 Instalando dependências do sistema para rendering de imagens..."

# Atualizar lista de pacotes
apt-get update

# Instalar dependências necessárias para render de imagens em Linux
apt-get install -y \
    build-essential \
    libcairo2-dev \
    libpango1.0-dev \
    libjpeg-dev \
    libgif-dev \
    librsvg2-dev \
    pkg-config

echo "📦 Instalando dependências do Node.js..."
npm install --include=dev

echo "✅ Build concluído com sucesso!"

#!/usr/bin/env bash
set -euo pipefail

# ==============================================================================
# TUG777 — Script de Despliegue Autónomo en Ubuntu Server (22.04 / 24.04)
# ==============================================================================

APP_DIR="${APP_DIR:-/opt/tug777-standalone}"
ANDROID_HOME="${ANDROID_HOME:-/opt/android-sdk}"
ANDROID_BUILD_TOOLS="${ANDROID_BUILD_TOOLS:-34.0.0}"
ANDROID_PLATFORM="${ANDROID_PLATFORM:-android-34}"
CMDLINE_TOOLS_URL="${CMDLINE_TOOLS_URL:-https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip}"
PB_VERSION="${PB_VERSION:-0.25.9}"
PB_HOST="${PB_HOST:-127.0.0.1}"
PB_PORT="${PB_PORT:-8091}"
NODE_MAJOR="${NODE_MAJOR:-22}"
KEYSTORE_PATH="${KEYSTORE_PATH:-${APP_DIR}/keys/tug777.keystore}"
KEYSTORE_ALIAS="${KEYSTORE_ALIAS:-tug777}"

echo ">>> [TUG777] Preparando directorios en ${APP_DIR}..."
sudo mkdir -p "${APP_DIR}/projects" "${APP_DIR}/keys" "${APP_DIR}/artifacts" "${APP_DIR}/data" "${APP_DIR}/pb_data"
sudo chown -R "$USER":"$USER" "${APP_DIR}"

# ------------------------------------------------------------------------------
# 1. Swap de 4 GB automático si la RAM física es menor a 4 GB (evita OOM en Gradle)
# ------------------------------------------------------------------------------
TOTAL_RAM_KB=$(awk '/MemTotal/ {print $2}' /proc/meminfo)
TOTAL_SWAP_KB=$(awk '/SwapTotal/ {print $2}' /proc/meminfo)
if [ "${TOTAL_RAM_KB}" -lt 4000000 ] && [ "${TOTAL_SWAP_KB}" -lt 3500000 ]; then
  echo ">>> [TUG777] RAM detectada < 4 GB (${TOTAL_RAM_KB} KB). Creando Swap de 4 GB..."
  if [ ! -f /swapfile ]; then
    sudo fallocate -l 4G /swapfile || sudo dd if=/dev/zero of=/swapfile bs=1M count=4096 status=progress
    sudo chmod 600 /swapfile
    sudo mkswap /swapfile
    sudo swapon /swapfile
    if ! grep -q '^/swapfile ' /etc/fstab; then
      echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab >/dev/null
    fi
    echo ">>> [TUG777] Swap de 4 GB activado."
  fi
fi

# ------------------------------------------------------------------------------
# 2. Dependencias del sistema + OpenJDK 17 fijado (JAVA_HOME)
# ------------------------------------------------------------------------------
echo ">>> [TUG777] Instalando git, curl, unzip, openssl y OpenJDK 17..."
sudo apt-get update -y
sudo apt-get install -y git curl unzip openssl openjdk-17-jdk gradle

ARCH=$(dpkg --print-architecture)
JAVA_HOME_DIR="/usr/lib/jvm/java-17-openjdk-${ARCH}"
if [ ! -d "${JAVA_HOME_DIR}" ]; then
  JAVA_HOME_DIR=$(dirname "$(dirname "$(readlink -f "$(command -v javac)")")")
fi
export JAVA_HOME="${JAVA_HOME_DIR}"
sudo update-alternatives --set java "${JAVA_HOME}/bin/java" >/dev/null 2>&1 || true
sudo update-alternatives --set javac "${JAVA_HOME}/bin/javac" >/dev/null 2>&1 || true

# ------------------------------------------------------------------------------
# 3. Android SDK (cmdline-tools, platform-tools, build-tools: zipalign/apksigner)
# ------------------------------------------------------------------------------
if [ ! -x "${ANDROID_HOME}/cmdline-tools/latest/bin/sdkmanager" ]; then
  echo ">>> [TUG777] Instalando Android cmdline-tools en ${ANDROID_HOME}..."
  sudo mkdir -p "${ANDROID_HOME}/cmdline-tools"
  sudo chown -R "$USER":"$USER" "${ANDROID_HOME}"
  curl -fsSL "${CMDLINE_TOOLS_URL}" -o /tmp/android-cmdline-tools.zip
  rm -rf /tmp/cmdline-unpack && mkdir -p /tmp/cmdline-unpack
  unzip -q -o /tmp/android-cmdline-tools.zip -d /tmp/cmdline-unpack
  rm -rf "${ANDROID_HOME}/cmdline-tools/latest"
  mv /tmp/cmdline-unpack/cmdline-tools "${ANDROID_HOME}/cmdline-tools/latest"
  rm -rf /tmp/android-cmdline-tools.zip /tmp/cmdline-unpack
fi

export ANDROID_HOME
export ANDROID_SDK_ROOT="${ANDROID_HOME}"
export PATH="${JAVA_HOME}/bin:${ANDROID_HOME}/cmdline-tools/latest/bin:${ANDROID_HOME}/platform-tools:${ANDROID_HOME}/build-tools/${ANDROID_BUILD_TOOLS}:${PATH}"

echo ">>> [TUG777] Aceptando licencias e instalando platform-tools y build-tools (${ANDROID_BUILD_TOOLS})..."
set +o pipefail
yes | sdkmanager --sdk_root="${ANDROID_HOME}" --licenses >/dev/null
set -o pipefail
sdkmanager --sdk_root="${ANDROID_HOME}" "platform-tools" "platforms;${ANDROID_PLATFORM}" "build-tools;${ANDROID_BUILD_TOOLS}"

sudo tee /etc/profile.d/tug777-env.sh >/dev/null <<EOF
export JAVA_HOME="${JAVA_HOME}"
export ANDROID_HOME="${ANDROID_HOME}"
export ANDROID_SDK_ROOT="${ANDROID_HOME}"
export PATH="${JAVA_HOME}/bin:${ANDROID_HOME}/cmdline-tools/latest/bin:${ANDROID_HOME}/platform-tools:${ANDROID_HOME}/build-tools/${ANDROID_BUILD_TOOLS}:\$PATH"
EOF

# ------------------------------------------------------------------------------
# 4. Node.js 22 & PM2
# ------------------------------------------------------------------------------
if ! command -v node >/dev/null 2>&1; then
  echo ">>> [TUG777] Instalando Node.js ${NODE_MAJOR}..."
  curl -fsSL "https://deb.nodesource.com/setup_${NODE_MAJOR}.x" | sudo -E bash -
  sudo apt-get install -y nodejs
fi

if ! command -v pm2 >/dev/null 2>&1; then
  echo ">>> [TUG777] Instalando PM2 global..."
  sudo npm install -g pm2
fi

# ------------------------------------------------------------------------------
# 5. PocketBase (enlazado exclusivamente a 127.0.0.1:8091)
# ------------------------------------------------------------------------------
if [ ! -f "${APP_DIR}/pocketbase" ]; then
  echo ">>> [TUG777] Descargando PocketBase v${PB_VERSION}..."
  PB_ARCH="amd64"
  [ "${ARCH}" = "arm64" ] && PB_ARCH="arm64"
  curl -fsSL "https://github.com/pocketbase/pocketbase/releases/download/v${PB_VERSION}/pocketbase_${PB_VERSION}_linux_${PB_ARCH}.zip" -o /tmp/pb.zip
  unzip -o /tmp/pb.zip -d "${APP_DIR}"
  rm -f /tmp/pb.zip
  chmod +x "${APP_DIR}/pocketbase"
fi

# ------------------------------------------------------------------------------
# 6. .env seguro (chmod 600) + Keystore automático (chmod 400)
# ------------------------------------------------------------------------------
if [ ! -f ".env" ] && [ -f ".env.example" ]; then
  cp .env.example .env
fi
touch .env

upsert_env_if_empty() {
  local key="$1"
  local val="$2"
  if grep -q "^${key}=" .env; then
    local cur
    cur=$(grep "^${key}=" .env | head -n1 | cut -d'=' -f2-)
    if [ -z "${cur}" ]; then
      sed -i "s|^${key}=.*|${key}=${val}|" .env
    fi
  else
    echo "${key}=${val}" >> .env
  fi
}

upsert_env_if_empty "PB_HOST" "${PB_HOST}"
upsert_env_if_empty "PB_PORT" "${PB_PORT}"
upsert_env_if_empty "PB_URL" "http://${PB_HOST}:${PB_PORT}"
upsert_env_if_empty "GEMINI_MODEL" "gemini-2.5-flash"
upsert_env_if_empty "KEYSTORE_PATH" "${KEYSTORE_PATH}"
upsert_env_if_empty "KEYSTORE_ALIAS" "${KEYSTORE_ALIAS}"
upsert_env_if_empty "SESSION_SECRET" "$(openssl rand -hex 32)"
upsert_env_if_empty "ADMIN_USER" "admin"
upsert_env_if_empty "ADMIN_PASSWORD" "$(openssl rand -base64 16 | tr -d '/+=')"
upsert_env_if_empty "KEYSTORE_PASS" "$(openssl rand -hex 12)"

# Cargar KEYSTORE_PASS y KEY_PASS desde .env
set -a
# shellcheck disable=SC1091
source .env
set +a

KEYSTORE_PASS="${KEYSTORE_PASS:-$(openssl rand -hex 12)}"
KEY_PASS="${KEY_PASS:-${KEYSTORE_PASS}}"
upsert_env_if_empty "KEY_PASS" "${KEY_PASS}"
chmod 600 .env

if [ ! -f "${KEYSTORE_PATH}" ]; then
  echo ">>> [TUG777] Generando keystore RSA 2048 en ${KEYSTORE_PATH}..."
  mkdir -p "$(dirname "${KEYSTORE_PATH}")"
  "${JAVA_HOME}/bin/keytool" -genkeypair -v \
    -keystore "${KEYSTORE_PATH}" \
    -alias "${KEYSTORE_ALIAS}" \
    -keyalg RSA -keysize 2048 -validity 10000 \
    -storepass "${KEYSTORE_PASS}" \
    -keypass "${KEY_PASS}" \
    -dname "CN=TUG777, OU=Platform Apps, O=TUG777, L=Miami, ST=FL, C=US"
  chmod 400 "${KEYSTORE_PATH}"
  echo ">>> [TUG777] Keystore generado con permisos 400."
else
  chmod 400 "${KEYSTORE_PATH}"
fi

echo ">>> [TUG777] Instalando dependencias npm y compilando frontend..."
npm install
npm run build

echo ">>> [TUG777] Iniciando servicios con PM2 (PocketBase en ${PB_HOST}:${PB_PORT})..."
pm2 delete tug777-platform tug777-pocketbase >/dev/null 2>&1 || true
pm2 start deploy/ecosystem.config.cjs
pm2 save

echo ">>> [TUG777] Despliegue completado."
echo ">>> Panel TUG777: http://$(hostname -I | awk '{print $1}'):${PORT:-3000}"
echo ">>> Usuario admin: ${ADMIN_USER} (consulta .env para ver ADMIN_PASSWORD generado)"

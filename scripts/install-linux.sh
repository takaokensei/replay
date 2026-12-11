#!/usr/bin/env bash
set -euo pipefail

# REPLAY — Clean Linux Desktop Installer & Uninstaller
# Installs a REPLAY AppImage or native binary into ~/.local with a proper
# FreeDesktop menu entry and icon — zero sudo required.
#
# Usage:
#   ./scripts/install-linux.sh /path/to/REPLAY.AppImage
#   ./scripts/install-linux.sh --uninstall

APP_NAME="REPLAY"
BIN_DIR="${HOME}/.local/bin"
APPS_DIR="${HOME}/.local/share/applications"
ICON_DIR="${HOME}/.local/share/icons/hicolor/256x256/apps"
TARGET_BIN="${BIN_DIR}/replay"
DESKTOP_FILE="${APPS_DIR}/replay.desktop"
ICON_FILE="${ICON_DIR}/replay.png"

if [[ "${1:-}" == "--uninstall" || "${1:-}" == "-u" ]]; then
  rm -f "${TARGET_BIN}" "${DESKTOP_FILE}" "${ICON_FILE}"
  if command -v update-desktop-database >/dev/null 2>&1; then
    update-desktop-database "${APPS_DIR}" >/dev/null 2>&1 || true
  fi
  echo "REPLAY removido de ${HOME}/.local com sucesso."
  exit 0
fi

SOURCE_BIN="${1:-}"
if [[ -z "${SOURCE_BIN}" ]]; then
  echo "Uso: $0 <caminho-para-REPLAY.AppImage-ou-binario>" >&2
  echo "     $0 --uninstall" >&2
  exit 1
fi

if [[ ! -f "${SOURCE_BIN}" ]]; then
  echo "Erro: arquivo não encontrado: ${SOURCE_BIN}" >&2
  exit 1
fi

mkdir -p "${BIN_DIR}" "${APPS_DIR}" "${ICON_DIR}"
cp -f "${SOURCE_BIN}" "${TARGET_BIN}"
chmod +x "${TARGET_BIN}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ICON="${SCRIPT_DIR}/../src-tauri/icons/128x128@2x.png"
if [[ -f "${REPO_ICON}" ]]; then
  cp -f "${REPO_ICON}" "${ICON_FILE}"
fi

cat > "${DESKTOP_FILE}" <<EOF
[Desktop Entry]
Type=Application
Name=${APP_NAME}
GenericName=Personal Media Library
GenericName[pt_BR]=Biblioteca Pessoal de Jogos e Animes
Comment=Organize your personal game and anime library with cinema playback and cloud sync
Comment[pt_BR]=Organize sua biblioteca pessoal de jogos e animes com player cinema e sincronização
Exec=${TARGET_BIN} %U
Icon=replay
Terminal=false
Categories=Game;AudioVideo;Utility;
StartupNotify=true
StartupWMClass=REPLAY
EOF

chmod 644 "${DESKTOP_FILE}"

if command -v update-desktop-database >/dev/null 2>&1; then
  update-desktop-database "${APPS_DIR}" >/dev/null 2>&1 || true
fi
if command -v gtk-update-icon-cache >/dev/null 2>&1; then
  gtk-update-icon-cache -f -t "${HOME}/.local/share/icons/hicolor" >/dev/null 2>&1 || true
fi

echo "REPLAY instalado em ${TARGET_BIN}"
echo "Atalho criado em ${DESKTOP_FILE}"

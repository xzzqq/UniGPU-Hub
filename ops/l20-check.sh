#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ -x .runtime/linux/bin/node ]]; then node=.runtime/linux/bin/node; else node=node; fi
export UNIGPU_DATA="${UNIGPU_DATA:-/var/lib/unigpu-hub}"
case "${1:-}" in
 --accept)
  if [[ -z ${UNIGPU_TEST_PASSWORD:-} ]]; then
    read -rs -p "本机平台管理员密码: " UNIGPU_TEST_PASSWORD
    echo
  fi
  if [[ -z ${UNIGPU_API_KEY:-} ]]; then
    read -rs -p "仅授权一条路由的API Key: " UNIGPU_API_KEY
    echo
  fi
  export UNIGPU_TEST_PASSWORD UNIGPU_API_KEY
  ;;
 --preflight)
  export UNIGPU_TEST_IMAGE="${2:?请指定已下载的可信vLLM镜像或镜像ID}"
  ;;
 *) echo "用法: sudo bash ops/l20-check.sh --preflight 本地镜像ID | --accept" >&2; exit 2 ;;
esac
exec "$node" ops/verify-l20.mjs "$1"

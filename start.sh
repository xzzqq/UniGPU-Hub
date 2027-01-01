#!/bin/sh
set -eu
umask 077
cd "$(dirname "$0")"
probe() {
  "$1" -e "if(Number(process.versions.node.split('.')[0])<24)process.exit(1);require('node:sqlite')" >/dev/null 2>&1
}
if [ -x .runtime/linux/bin/node ] && probe .runtime/linux/bin/node; then
  exec .runtime/linux/bin/node launch.mjs "$@"
fi
if command -v node >/dev/null 2>&1 && probe node; then
  exec node launch.mjs "$@"
fi
if [ "$(uname -s)" != Linux ]; then
  echo 'Require Node.js 24+ or use start.cmd on Windows.' >&2
  exit 1
fi
case "$(uname -m)" in
  x86_64|amd64) arch=x64; digest=e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17 ;;
  aarch64|arm64) arch=arm64; digest=1d72b6c0f94bed300f455af7a57c373b1b899cf6768c51176b336a200db5de31 ;;
  *) echo 'Install Node.js 24+ for this architecture first.' >&2; exit 1 ;;
esac
name=node-v24.24.0-linux-$arch
file=.runtime/$name.tar.xz
mkdir -p .runtime/linux
for c in sha256sum tar xz; do
  command -v "$c" >/dev/null 2>&1 || { echo "Missing $c. Install Node.js 24+ or this tool." >&2; exit 1; }
done
if [ ! -f "$file" ]; then
  echo "Downloading Node.js from nodejs.org into .runtime ..."
  tmp=$(mktemp .runtime/download.XXXXXXXX)
  trap 'rm -f "$tmp"' EXIT
  url=https://nodejs.org/dist/v24.24.0/$name.tar.xz
  if command -v curl >/dev/null 2>&1; then
    curl --proto '=https' --proto-redir '=https' -fsSL --retry 2 "$url" -o "$tmp"
  else
    wget --https-only -O "$tmp" "$url"
  fi
  printf '%s  %s\n' "$digest" "$tmp" | sha256sum -c -
  mv "$tmp" "$file"
  trap - EXIT
fi
printf '%s  %s\n' "$digest" "$file" | sha256sum -c -
tar -xJf "$file" -C .runtime/linux --strip-components=1 "$name/bin/node" "$name/LICENSE"
probe .runtime/linux/bin/node || { echo 'Runtime incompatible. Install Node.js 24+ on this system.' >&2; exit 1; }
exec .runtime/linux/bin/node launch.mjs "$@"

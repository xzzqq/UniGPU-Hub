#!/usr/bin/env bash
# Dedicated Ubuntu ECS with the Alibaba-provided NVIDIA driver.
set -Eeuo pipefail
cd "$(dirname "$0")/.."
fail(){ echo "$*" >&2; exit 1; }
[[ $(id -u) == 0 ]] || fail "请用 sudo bash ops/install-aliyun.sh"
source /etc/os-release
[[ $ID == ubuntu && ($VERSION_ID == 22.04 || $VERSION_ID == 24.04) && $(uname -m) == x86_64 ]] || fail "仅支持Ubuntu 22.04/24.04 x86_64"
[[ -d /run/systemd/system ]] || fail "需要systemd"
nvidia-smi --query-gpu=index,name,driver_version,memory.total --format=csv || fail "请先通过阿里云GPU镜像安装驱动并重启"
dest=/opt/unigpu-hub
state=/var/lib/unigpu-hub
unit=unigpu-l20.service
[[ ! -e /etc/systemd/system/$unit ]] || fail "已安装，请使用systemctl管理服务，升级前请先备份"
[[ ! -e $dest ]] || fail "$dest 已存在，请确认旧安装并备份后再操作"
if systemctl is-active --quiet unigpu-hub.service; then fail "请勿与已有管理端共用数据库"; fi
[[ ! -e $state/live.sqlite ]] || fail "检测到已有数据库，安装器只用于新机"
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y ca-certificates curl gnupg xz-utils
if ! command -v docker >/dev/null; then
 apt-get install -y docker.io
fi
systemctl enable --now docker
docker info >/dev/null
if ! docker info --format '{{json .Runtimes}}' | grep -q '"nvidia"'; then
 [[ -z $(docker ps -q) ]] || fail "已有运行中的容器，请在维护窗口配置NVIDIA Container Toolkit"
 if ! command -v nvidia-ctk >/dev/null; then
  install -d -m 0755 /etc/apt/keyrings
  curl -fsSL --retry 3 https://nvidia.github.io/libnvidia-container/gpgkey |
   gpg --batch --yes --dearmor -o /etc/apt/keyrings/unigpu-nvidia.gpg
  chmod 0644 /etc/apt/keyrings/unigpu-nvidia.gpg
  echo 'deb [signed-by=/etc/apt/keyrings/unigpu-nvidia.gpg] https://nvidia.github.io/libnvidia-container/stable/deb/amd64 /' >/etc/apt/sources.list.d/unigpu-nvidia.list
  apt-get update
  apt-get install -y nvidia-container-toolkit
 fi
 nvidia-ctk runtime configure --runtime=docker
 systemctl restart docker
fi
docker info --format '{{json .Runtimes}}' | grep -q '"nvidia"' || fail "GPU容器运行时尚未就绪"
if ! id unigpu-l20 >/dev/null 2>&1; then
 useradd --system --user-group --home-dir "$state" --shell /usr/sbin/nologin unigpu-l20
else
 [[ $(getent passwd unigpu-l20 | cut -d: -f6) == "$state" ]] || fail "同名账号已存在"
fi
install -d -o unigpu-l20 -g unigpu-l20 -m 0700 "$state"
# Download Node under a dedicated account, with the checksum pinned in start.sh.
tmp=$(mktemp -d /opt/unigpu-install.XXXXXXXX)
trap 'rm -rf -- "$tmp"' EXIT
cp -R lib public launch.mjs server.mjs agent.mjs package.json start.sh LICENSE "$tmp/"
mkdir "$tmp/ops"
cp ops/*.mjs ops/l20-check.sh ops/nginx-gateway.conf "$tmp/ops/"
chown -R unigpu-l20:unigpu-l20 "$tmp"
runuser -u unigpu-l20 -- env PATH=/usr/bin:/bin UNIGPU_DATA="$state" /bin/bash "$tmp/start.sh" --check
chown -R root:root "$tmp"
chmod -R u=rwX,go=rX "$tmp"
install -d -m 0750 /etc/unigpu-hub
if [[ ! -e /etc/unigpu-hub/l20.env ]]; then
 (umask 077; printf '%s\n' 'UNIGPU_ENGINE_REPOS=vllm/vllm-openai' > /etc/unigpu-hub/l20.env)
fi
mv "$tmp" "$dest"
trap - EXIT
cat > /etc/systemd/system/$unit <<'UNIT'
[Unit]
Description=UniGPU-Hub single-host GPU service
After=network-online.target docker.service
Requires=docker.service
[Service]
User=unigpu-l20
Group=unigpu-l20
SupplementaryGroups=docker
WorkingDirectory=/opt/unigpu-hub
Environment=UNIGPU_HOST=127.0.0.1 UNIGPU_DATA=/var/lib/unigpu-hub UNIGPU_PRIVATE_SETUP=1 UNIGPU_BIND=127.0.0.1 PORT=8787
EnvironmentFile=/etc/unigpu-hub/l20.env
ExecStart=/bin/bash /opt/unigpu-hub/start.sh --docker --no-open
Restart=on-failure
RestartSec=5
UMask=0077
NoNewPrivileges=yes
PrivateTmp=yes
[Install]
WantedBy=multi-user.target
UNIT
systemctl daemon-reload
systemctl enable --now "$unit"
for i in {1..45}; do
 if systemctl is-active --quiet "$unit" && [[ -s $state/setup.url ]]; then
  echo '已启动。通过SSH隧道连接127.0.0.1:8787，执行 sudo cat /var/lib/unigpu-hub/setup.url 获取本次初始化链接。'
  exit 0
 fi
 sleep 1
done
fail "请检查 systemctl status $unit 和 journalctl -u $unit"

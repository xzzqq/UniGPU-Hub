<p align="center"><img src="public/logo.svg" width="68" alt="UniGPU-Hub"></p>
<h1 align="center">UniGPU-Hub</h1>
<p align="center"><strong>Manage GPU workstations, deploy models and route inference traffic from one console.</strong></p>
<p align="center">English · <a href="README.md">简体中文</a> · <a href="#quick-start">Quick start</a> · <a href="CONTRIBUTING.md">Contributing</a> · <a href="LICENSE">MIT</a></p>

UniGPU-Hub is a self-hosted control plane for teams running a mix of GPU workstations, local inference services and cloud APIs. Find a node with enough free memory, deploy a pinned model revision, and give applications a stable model name through the AI gateway. Inspect the selected upstream, latency, token usage and estimated cost for individual requests.

![Compute overview in the bundled Chinese-language demo](docs/images/home.png)

> **v0.14.0 technical preview.** The UI and most operator guides are in Chinese. Screenshots use simulated workloads. The SQLite controller supports same-host active/standby processes, server-side paging and separate single-tenant installations. Placement policies support up to 32 independent model services per batch. The [operations guide](docs/管理面主备与租户隔离.md) explains the limits. Cross-host recovery has not been validated. Financial settlement is out of scope.

## Quick start

For a dedicated Alibaba Cloud Ubuntu instance with four NVIDIA L20 GPUs, see the [single-host installation and acceptance guide (Chinese)](docs/阿里云L20单机部署与验收.md). The guide covers CUDA and image checks, Qwen4-35B-A3B, route-scoped API keys and metering. Hardware validation is pending.

Use Node.js 24 or later with `node:sqlite`. No dependency installation, GPU or Docker daemon is needed for the demo.

```bash
git clone https://github.com/xzzqq/UniGPU-Hub.git
cd UniGPU-Hub
node launch.mjs --demo
```

Go to [the local console](http://127.0.0.1:8787/). Select **系统管理员** to fill in the demo credentials, click **登录**, then select **人工智能研究院**. Visit **算力拓扑** for GPU telemetry, **模型仓库** for model imports and **试验场** for side-by-side testing. The demo simulates downloads and deployments.

Open **操作向导** in the lower right for a guided walkthrough. To try node enrollment, go to **算力节点 → 纳管节点**. The right-hand drawer accepts sample hardware details in demo mode. In live mode, generate the enrollment command and run it on the worker to report its hardware. The sidebar keeps its scroll position as you switch pages or refresh the workspace.

Stop the demo with Ctrl+C before starting the live control plane on the same port.

| Operation | Windows PowerShell | Linux |
| --- | --- | --- |
| Check prerequisites | `.\start.cmd --check` | `bash start.sh --check` |
| Start the live controller | `.\start.cmd` | `bash start.sh` |
| Enable local Docker execution | `.\start.cmd --docker` | `bash start.sh --docker` |
| Start an enrolled worker | `.\start.cmd --agent` | `bash start.sh --agent` |

The launcher may download a verified Node.js runtime when no suitable local version is found. For an offline installation, provision Node.js ahead of time. Open the one-time setup link printed on first launch, initialize a tenant and set distinct admin, security and audit credentials. Keep the default loopback binding until access controls and TLS are in place.

## What you can do

- **Inventory and scheduling.** Inspect GPU utilization, memory and workloads per node. Schedule containers on Docker workers and workstations. Kubernetes integration provides read-only inventory and optional DCGM telemetry.
- **Model distribution.** Import a local Safetensors directory or sync a ModelScope revision. Check files before transfer, resume at file boundaries and mount a verified copy read-only on the assigned worker.
- **Multi-node inference.** Assign homogeneous NVIDIA workers and a leader. Configure TCP or RoCE, per-node HCAs and tensor or pipeline parallelism. The controller checks all image IDs before starting workers. Hardware performance is unverified.
- **Deployment templates.** Use six sample configurations or save tenant presets. Import selected GPUStack and GPUWorks fields from a single specification. Shell commands and executable packages are not run. See the [multi-node guide](docs/跨机推理与模板.md).
- **Inference and development.** Select a vLLM, SGLang or vLLM-Ascend runtime. Configure full devices, MIG partitions or HAMi-core sharing. Create JupyterLab workspaces and single-container applications. Single-host prefill/decode separation requires a compatible SGLang and Mooncake environment.
- **Evaluation.** Compare chat, image generation, video generation, embedding and reranking in the playground. Run concurrency sweeps for chat services and export latency and throughput results.
- **Gateway and accounting.** Route chat traffic to local models and cloud providers with direct, round-robin, weighted or adaptive policies. Set rate limits, concurrency limits and monthly quotas. Export tenant usage and cost estimates to CSV.
- **[Agent development](docs/智能体开发与工具接入.md).** Connect a chat model to knowledge bases, skills, approved MCP tools and read-only SQLite queries. Test the draft and inspect tool results before publishing.
- **Visual workflows.** Drag nodes onto the canvas, wire conditional paths, test with a sample query and publish a version. Multiple agents owned by the same user in one tenant can pin that version. Each run follows one path without loops or parallel branches.
- **[Application center](docs/应用发布与调用.md).** Publish to the app gallery, a web page, an API, an embedded view or MCP. Configure the audience, issue channel-specific keys and review usage.
- **Administration.** Edit tenant quotas, rename departments and manage tenant members. Check dependencies before deletion. Security administrators control account creation, roles and platform identities. See the [organization guide](docs/运行与配置.md#组织与用户管理). Integrate an external SSO broker. Search Markdown or text documents with keyword retrieval.

In **算力拓扑**, select a cluster to focus its servers, click the idle legend to highlight free accelerators, or click a slot to inspect its workload and metrics. The 3D scene groups machines logically. Use **层级拓扑** for the original hierarchy.

![3D cluster overview with per-device allocation in the demo](docs/images/topology.png)

## Deployment model

The controller serves the UI and API, schedules jobs, stores model files and keeps metadata in SQLite. An embedded worker can run on the same host. Remote agents poll the controller for assigned jobs and cache model files locally. The controller calls inference endpoints on explicitly configured hosts. A CPU-only VM can manage remote GPU workers or proxy cloud models.

For a live deployment, bring the required drivers, images, model licenses and storage. Validate the intended hardware, permissions and network path before admitting workloads. Mock tests do not establish compatibility with physical Ascend devices, live cloud accounts or the ModelScope service.

## First API request

Configure a chat upstream in **外部模型** or deploy one from **模型仓库**. Create an enabled gateway route called `ai-working` and issue a platform API key for the same tenant. Supply it to the client through `UNIGPU_API_KEY`.

```bash
curl -fsS http://127.0.0.1:8787/v1/models \
  -H "Authorization: Bearer $UNIGPU_API_KEY"

curl -fsS http://127.0.0.1:8787/v1/chat/completions \
  -H "Authorization: Bearer $UNIGPU_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model":"ai-working","messages":[{"role":"user","content":"Explain GPU memory in one sentence."}],"stream":false}'
```

The public API supports model discovery and streaming or non-streaming text chat. The additional modalities are available through the playground. Requests sent directly to a worker bypass platform metering.

## Development and documentation

```bash
node --test --test-concurrency=1
node build-demo.mjs
```

The second command builds a standalone HTML demo. Runtime data, database snapshots and generated demos stay outside Git.

[Console walkthrough (Chinese)](docs/控制台体验与验收.md) · [Installation](UniGPU-Hub-0.14.0-部署指南.md) · [Operations](docs/运行与配置.md) · [Model repository](docs/模型仓库使用指南.md) · [Inference engines](docs/推理引擎接入.md) · [Gateway](docs/AI网关与单机部署.md) · [Validation and limitations](docs/验收与能力边界.md)

See [Contributing](CONTRIBUTING.md), [Code of conduct](CODE_OF_CONDUCT.md), [Security](SECURITY.md) and [Changelog](CHANGELOG.md).

## License

UniGPU-Hub is available under the [MIT License](LICENSE). Retain the copyright and permission notices when redistributing copies or substantial portions. Models, images, drivers and external services have their own [terms](THIRD_PARTY_NOTICES.md).

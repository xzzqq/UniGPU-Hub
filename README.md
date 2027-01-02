<p align="center"><img src="public/logo.svg" width="68" alt="UniGPU-Hub"></p>
<h1 align="center">UniGPU-Hub</h1>
<p align="center"><strong>把团队的GPU工作站、推理服务和云模型接入同一个控制台。</strong></p>
<p align="center">
  <a href="README.en.md">English</a> · 简体中文 · <a href="#快速开始">快速开始</a> · <a href="docs/运行与配置.md">部署文档</a> · <a href="CONTRIBUTING.md">参与开发</a>
</p>
<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-087E75" alt="MIT"></a>
  <a href="CHANGELOG.md"><img src="https://img.shields.io/badge/version-0.14.0-13547A" alt="0.14.0"></a>
  <img src="https://img.shields.io/badge/Node.js-24%2B-357A38" alt="Node.js 24+">
  <img src="https://img.shields.io/badge/Windows%20%7C%20Linux-管理端-44546A" alt="Windows / Linux">
</p>

团队有几台空闲GPU工作站，还在调用公有云模型。管理员想知道哪张卡能放下新模型，开发者希望切换模型时不用改应用配置，项目负责人需要按租户看用量。**UniGPU-Hub**把这三件事放在一起处理。

在控制台查看空闲显存，选择模型版本和推理引擎，部署到MaaS集群。把本地服务和云端对话模型放到同一条网关路由，应用只需持有平台密钥和一个虚拟模型名。每次调用都可以回查命中的服务与计量记录。

![算力概览，展示GPU分配、节点、模型、费用和趋势](docs/images/home.png)

> **v0.14.0技术预览**　适合个人实验室、研发团队和内网试点。本文截图均来自项目自带的演示环境，卡数、负载和费用为样例。真实环境支持SQLite单写、同机主备进程和独立租户部署。跨主机恢复需外部存储与编排支持，尚未完成真实集群验证，不提供财务结算。请先阅读[验收与能力边界](docs/验收与能力边界.md)。

## 快速开始

**管理面与调度**　节点、模型服务、实例、应用和账单支持服务端分页。部署模型时展开“调度与批量部署”，可选择紧凑优先、分散优先或负载均衡，一次创建最多32个独立服务。主备和独立隔离域需要单独启用。参见[配置与实测范围](docs/管理面主备与租户隔离.md)。

**阿里云4×L20单机验证**　请先阅读[部署与验收指南](docs/阿里云L20单机部署与验收.md)。新装Ubuntu专用机可使用安装脚本，先检查驱动、镜像和四卡CUDA，再同步Qwen4-35B-A3B，最后验证试验场、限定路由的API密钥及流式账单。该方案尚待实机验收。

准备支持`node:sqlite`的Node.js 24或更高版本。项目不需要运行`npm install`。仅体验界面或接入云模型时，无需GPU和Docker。

```bash
git clone https://github.com/xzzqq/UniGPU-Hub.git
cd UniGPU-Hub
node launch.mjs --demo
```

打开[本机控制台](http://127.0.0.1:8787/)，点击“系统管理员”填入测试用户名和密码，再点“登录”，选择“人工智能研究院”。先到“算力拓扑”点开一台节点，再到“模型仓库 → ModelScope社区”选择一个样例模型，确认同步并点击“部署”。最后去“试验场”发起对比。演示流程使用模拟数据。

**第一次使用**　登录后点击右下角的“操作向导”，选择部署模型、部署Docker应用、查看集群与单卡、创建容器实例、开发智能体、编排工作流、发布模型API或导出账单。向导根据当前账号权限显示任务，自动打开对应页面并标出操作位置。点击进度条可以跳转步骤，按Esc收起后可点“继续向导”返回。向导不会代替用户提交操作，刷新页面或退出登录后进度重置。

**纳管第一台节点**　用系统管理员账号进入“算力节点”，点击“纳管节点”。在右侧抽屉选择租户、填写节点名称并选择接入方式。演示环境可以手动填写硬件配置，真实环境请按[部署指南](UniGPU-Hub-0.14.0-部署指南.md)启动工作端。

切换菜单或点击工作区的刷新按钮时，左侧导航会保留滚动位置。首次通过链接进入页面时，导航会定位到对应菜单。

| 目标 | Windows PowerShell | Linux |
| --- | --- | --- |
| 检查环境 | `.\start.cmd --check` | `bash start.sh --check` |
| 体验样例数据 | `.\start.cmd --demo` | `bash start.sh --demo` |
| 启动真实管理端 | `.\start.cmd` | `bash start.sh` |
| 允许本机执行Docker任务 | `.\start.cmd --docker` | `bash start.sh --docker` |
| 单独启动工作节点 | `.\start.cmd --agent` | `bash start.sh --agent` |

**首次使用真实环境**　先按Ctrl+C停止演示服务。运行真实管理端后，打开终端打印的带一次性初始化码的地址。创建租户并分别设置系统、安全、审计管理员的密码。管理端默认仅监听`127.0.0.1:8787`。启动脚本找不到可用运行时时会尝试从Node.js官网下载并校验。离线部署请预装运行时，详见[安装与升级](UniGPU-Hub-0.14.0-部署指南.md)。

## 核心功能

| 任务 | 在UniGPU-Hub中如何完成 |
| --- | --- |
| 找到空闲GPU | 接入工作站、Docker节点和只读Kubernetes集群。按租户和集群筛选，切换GPU利用率与显存热力图，下钻到单卡 |
| 跨机部署 | 选择主节点和成员、每机卡数、机内TP与机间PP或全局TP。按工作节点配置TCP或RoCE、HCA端口、GID和Traffic Class |
| 复用推理配置 | 选择内置或租户模板，导入GPUStack、GPUWorks常用配置字段。按工作节点白名单拉取镜像，各节点镜像ID一致后启动 |
| 发布模型服务 | 上传Safetensors目录，或从ModelScope按版本同步。选择vLLM、SGLang、vLLM-Ascend等引擎，设置整卡、MIG或HAMi-core共享规格与启动参数 |
| 管理开发环境 | 在算力集群创建JupyterLab实例，按模板部署单容器应用。管理实例启停、端口与资源用量 |
| 对比模型 | 在试验场对比对话、文生图、视频生成、向量化和重排结果。对话服务可按并发档位压测，查看首词延迟、吞吐和失败情况 |
| 统一模型调用 | 接入百炼、火山方舟、DeepSeek或兼容接口。为虚拟模型设置直连、轮询、加权轮询或智能路由，控制QPS、RPM、TPM、并发与月度配额 |
| 核算使用成本 | 按输入和输出词元或调用次数计量，保留调用时单价，查看趋势和调用明细，导出CSV |
| 开发智能体 | 选择对话模型，编排提示词、知识库、Skills、MCP与只读数据源。关联已发布的工作流版本，在对话调试中查看节点输出与耗时 |
| 可视化工作流 | 从空白画布或模板开始，拖入节点并连线，配置条件、检索、工具、模型与回复。试运行后发布，可供多个智能体复用 |
| 应用中心 | [发布与接入](docs/应用发布与调用.md) · 应用广场、独立Web页、API、网站嵌入和MCP。按用户、部门或租户授权，支持下架、密钥撤销、运行日志与用量统计 |
| 管理团队 | 在[组织与用户](docs/运行与配置.md#组织与用户管理)中搜索、编辑和删除租户、部门与成员，检查资源依赖。系统、安全、审计管理员分工管理，支持可信身份代理接入SSO |

### 推理模板和跨机部署

在“推理模板”选择跨机配置，或从“模型服务 → 部署模型”切换至跨机分布式。以两台各2张卡的机器为例，vLLM可以配置TP=2、PP=2，SGLang可以使用全局TP=4。当前支持同型号NVIDIA整卡和Linux Docker工作节点。多机硬件、RoCE吞吐和厂商镜像需在实际环境验证。

![推理模板](docs/images/market.png)

[跨机部署与模板导入指南](docs/跨机推理与模板.md)包含两节点配置示例和模板转换范围。内置配置由本项目编写，未收录第三方市场的完整模板库。

### 算力拓扑

集群视图默认从上方展示3D服务器和卡槽。点击“空闲”高亮空闲卡，点击集群名聚焦该集群，再点单卡查看关联负载和历史曲线。可切换GPU利用率和显存使用率。层级拓扑仍按管理关系排列。详见[状态判定与监控指南](docs/试验场与算力监控.md)。

![3D集群视图展示每台服务器的卡型、卡数与占用状态](docs/images/topology.png)

<details>
<summary><strong>模型仓库 · 查看ModelScope列表和已入库版本</strong></summary>

![模型仓库社区目录](docs/images/repository.png)

社区同步前可查看文件和体积。后台按文件重试，已完成的分片可以复用。服务引用的版本受删除保护。

</details>

<details>
<summary><strong>模型服务 · 从部署到对外调用</strong></summary>

![模型列表、状态筛选与常用操作](docs/images/model-services.png)

按Ctrl+K查找页面或资源。在模型服务页点“部署资源”可打开仓库、模板或引擎。部署完成后，先在试验场验证回复，再从运行中的本地对话服务行末“更多”创建路由，最后到AI网关为该路由签发密钥。详见[控制台操作与验收](docs/控制台体验与验收.md)。

![模型部署抽屉](docs/images/deployment.png)

![试验场对话界面](docs/images/playground.png)

</details>

<details>
<summary><strong>AI网关 · 查看路由和流量</strong></summary>

![AI网关的路由与调用概况](docs/images/gateway.png)

</details>

<details>
<summary><strong>计量 · 查看费用趋势和账单</strong></summary>

![用量与账单的统计视图](docs/images/bill.png)

</details>

## 架构

```mermaid
flowchart TB
    UI["浏览器控制台"] --> Control["管理端 · 权限、调度与审计"]
    App["业务应用"] --> GW["AI网关 · 路由、限流与计量"]
    subgraph Hub["同一管理进程"]
        Control --> Store["SQLite与模型文件"]
        Control --> GW
        GW --> Store
    end
    MS["ModelScope"] -->|"按需同步"| Control
    Agent["工作节点Agent"] -->|"心跳、领取任务、下载文件"| Control
    Agent -->|"启动容器"| Docker["推理服务、JupyterLab和应用"]
    Agent -->|"只读采集"| K8s["Kubernetes"]
    GW -->|"模型调用"| Docker
    GW --> Cloud["公有云模型API"]
```

- **单机**　内置工作站可以只采集本机信息。如需启动容器，显式开启`--docker`。内置节点校验仓库文件后直接只读挂载。
- **分离部署**　管理端可以放在普通虚拟机上，工作节点主动领取任务。被调度的节点按需下载并校验模型文件，复用节点本地缓存。管理端通过`UNIGPU_HOSTS`指定的可信地址访问推理端口。
- **推理环境**　实际部署需自行准备适配的驱动、容器运行时、可用镜像和模型许可。PD分离当前为单机SGLang与Mooncake方案。vGPU依赖相应硬件或共享运行库。昇腾适配仍需实机验证。

## 接入第一个模型

**没有GPU**　进入“运营管理 → 外部模型”，配置服务商、模型ID、密钥和单价，点击“测试连接”。在“AI网关”创建名为`ai-working`的路由，绑定已测试的对话服务。

**有GPU工作节点**　先创建MaaS集群，准备推理镜像。打开“模型仓库”上传或同步权重，版本就绪后点击“部署”。指定集群、引擎、卡数和启动参数。待试验场验证通过后，可将本地服务加入同一条路由。

在“API密钥”创建同租户的平台密钥，将其通过环境变量`UNIGPU_API_KEY`提供给客户端。以下示例使用Bash和已创建的`ai-working`路由。

```bash
curl -fsS http://127.0.0.1:8787/v1/models \
  -H "Authorization: Bearer $UNIGPU_API_KEY"

curl -fsS http://127.0.0.1:8787/v1/chat/completions \
  -H "Authorization: Bearer $UNIGPU_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model":"ai-working","messages":[{"role":"user","content":"用一句话解释GPU显存。"}],"stream":false}'
```

公开API支持模型列表和流式、非流式文本对话。其他模态通过试验场验证。启用网关路由后，租户的平台密钥只访问已启用的路由。绕过管理端直连推理端口的请求不会进入平台账单。

<details>
<summary><strong>工作流编排 · 拖放节点、试运行与关联智能体</strong></summary>

![可视化工作流画布](docs/images/workflow.png)

[查看工作流与智能体关联步骤](docs/智能体开发与工具接入.md#可视化工作流)

</details>

<details>
<summary><strong>组织与用户 · 查看三员分工和成员管理</strong></summary>

![系统管理员的用户管理页面](docs/images/organization.png)

[查看组织管理说明](docs/运行与配置.md#组织与用户管理)

</details>

## 文档

| 使用场景 | 阅读入口 |
| --- | --- |
| 管理面与调度 | [进程主备、租户隔离、分页与调度基准](docs/管理面主备与租户隔离.md) |
| 控制台操作 | [快速查找、部署与调用验证](docs/控制台体验与验收.md) |
| 安装、升级与参数 | [部署指南](UniGPU-Hub-0.14.0-部署指南.md) · [运行与配置](docs/运行与配置.md) |
| 权重和推理镜像 | [模型仓库](docs/模型仓库使用指南.md) · [推理引擎](docs/推理引擎接入.md) |
| 推理服务与观测 | [部署与压测](docs/推理部署与压测.md) · [试验场与监控](docs/试验场与算力监控.md) |
| 智能体与工具 | [开发、知识检索、MCP与SQLite接入](docs/智能体开发与工具接入.md) |
| 应用中心 | [发布渠道、访问范围、密钥与调用示例](docs/应用发布与调用.md) |
| 外部接口与网关 | [外部模型](docs/外部模型接入.md) · [网关与备份](docs/AI网关与单机部署.md) |
| 上线前检查 | [能力边界与验收](docs/验收与能力边界.md) · [安全说明](SECURITY.md) · [变更记录](CHANGELOG.md) |

## 参与开发

```bash
node --test --test-concurrency=1
node build-demo.mjs
```

第二条命令会生成独立的`UniGPU-Hub-0.14.0-离线演示.html`。测试默认使用本地临时数据和模拟上游，无法替代GPU、云账号和大文件下载验收。欢迎提交可复现的问题、硬件实测记录和补丁。请先阅读[贡献指南](CONTRIBUTING.md)与[行为准则](CODE_OF_CONDUCT.md)。安全问题请遵循[私下报告流程](SECURITY.md)。

## 版本打包

使用三段式版本号，新增功能递增次版本号，修复问题递增补丁号。版本号按数字分段比较，0.10.0高于0.9.0。更新 `package.json`、版本记录和文档并提交后，在Git仓库运行 `npm run release:build`，即可在 `dist/` 生成同一版本的源码包和离线演示页。功能名称记录在[版本记录](CHANGELOG.md)中。

## 开源协议

UniGPU-Hub采用[MIT许可证](LICENSE)。允许使用、修改、分发及商业使用。分发软件或其实质部分时请保留原版权及许可声明。项目按现状提供，不附带担保。模型、镜像、驱动与第三方服务分别遵循各自的许可或服务条款，详见[第三方说明](THIRD_PARTY_NOTICES.md)。

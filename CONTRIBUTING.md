# 参与UniGPU-Hub开发

欢迎以中文或英文提交Issue和Pull Request。推荐从补齐某种硬件的实测记录、改进部署文档、修复一个能复现的问题开始。

## 准备开发环境

安装带`node:sqlite`的Node.js 24或更高版本。Fork项目后克隆自己的仓库，创建独立分支。从仓库根目录运行以下命令。

```bash
git switch -c fix/model-import
node launch.mjs --demo
```

浏览器访问[本机演示](http://127.0.0.1:8787/)。演示只适合验证交互。调试持久化或权限时请使用单独的`UNIGPU_DATA`目录并运行`node launch.mjs`。不要指向现有服务的数据目录。

| 修改方向 | 主要入口 |
| --- | --- |
| 管理API、会话与持久化 | `server.mjs`、`lib/control.mjs`、`lib/data.mjs` |
| 节点采集与任务执行 | `agent.mjs`、`lib/worker.mjs` |
| 权重与引擎分发 | `lib/repository.mjs`、`lib/repo-service.mjs`、`lib/model-files.mjs`、`lib/modelscope.mjs`、`lib/engines.mjs` |
| 网关、外部模型和计量 | `lib/gateway.mjs`、`lib/external.mjs`、`lib/inference.mjs`、`lib/stream.mjs` |
| 控制台与离线演示 | `public/`、`build-demo.mjs` |
| 自动化测试 | `tests/` |

## 提交前验证

```bash
node --test --test-concurrency=1
node build-demo.mjs
git diff --check
```

- 修复缺陷请提供复现步骤和回归测试。涉及数据权限的改动同时覆盖授权成功与跨租户拒绝。
- 页面有调整时，说明真实服务和离线演示的区别。截图仅使用脱敏数据。
- 硬件适配请记录操作系统、驱动、设备型号、镜像版本、参数与实测结果。请明确哪些步骤只用了模拟数据。
- 不要提交模型权重、Docker归档、数据库、密钥、日志、客户资料、生成的离线页面和本地运行时。
- 新增外部依赖或资产请列出来源、版本和许可证。提交的内容应有权按本项目的MIT许可证分发。

## 提交变更

每个Pull Request解决一个明确问题，写清改动范围、验证命令、结果以及升级影响。涉及数据库或工作端协议时，请说明旧版兼容性和回退方法。较大的架构调整建议先在Issue中讨论。

安全问题请先阅读[安全说明](SECURITY.md)。所有参与者遵守[行为准则](CODE_OF_CONDUCT.md)。

## For English-speaking contributors

Issues and pull requests in English are welcome. Start the demo and run the checks above from the repository root. Include reproduction steps, expected and observed behavior, and the scope of hardware validation. Keep secrets and customer data out of reports. Explain migrations and backward compatibility for changes to storage or worker protocols. Only contribute material you may distribute under the MIT License.

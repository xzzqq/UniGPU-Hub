# 安全说明与漏洞报告

## 私下报告

如果发现凭据泄露、跨租户访问、非预期容器启动或其他可能影响安全的问题，请勿在公开Issue、Pull Request或演示环境中披露利用细节。

1. 打开仓库的 **Security → Advisories**。若显示 **Report a vulnerability**，请使用该私密入口。
2. 如果仓库尚未开启私密报告，可提交一个仅请求维护者开启私密报告渠道的Issue。请勿附上漏洞描述、可利用代码、客户数据、内部地址或密钥。
3. 私下报告请说明受影响版本、部署方式、最小复现条件、影响范围和已做的缓解措施。使用临时账号与合成数据。已暴露的凭据请立即撤销并轮换。

项目目前处于技术预览阶段。请注明问题是否能在最新主分支复现。项目尚未承诺长期支持分支或固定修复时限。

## 部署前检查

- 默认只监听回环地址。让其他主机访问前，部署TLS和网络访问控制。限制工作节点推理端口与管理端之间的通信。
- Docker执行权限可以启动工作负载。只向可信节点开启，并限制可用镜像、摘要和宿主挂载。将远端Agent凭据按节点保管。
- SSO入口依赖可信身份代理。代理必须清除来自客户端的身份头，不允许绕过代理直接使用身份入口。
- 将数据库、备份、模型缓存、工作卷和环境变量限制在授权服务账号范围内。数据库快照与外部模型主密钥分开保存。不要上传运行目录。
- 模型上线前校验来源与许可证，核验镜像和文件摘要。入库检查不等同于对模型行为或第三方代码的安全审计。
- 演示环境只用于体验。共享硬件或存放敏感业务数据前，请审查[权限和隔离范围](docs/验收与能力边界.md)。

## Reporting in English

Use **Security → Advisories → Report a vulnerability** if enabled. If the option is missing, open a public issue asking only for a private reporting channel. Keep the vulnerability details private. Include the version, deployment mode, potential impact and a minimal sanitized reproduction in the private report. Rotate any exposed credentials immediately.

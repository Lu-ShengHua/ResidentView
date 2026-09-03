# ResidentView Relay

- `ResidentView.Relay.Service`：Windows Service；7443 为内网 mTLS 代理入口，7444 仅监听 localhost 并交给 Tailscale Serve。
- `ResidentView.Relay.Admin`：需要管理员权限的 WPF 状态和设备管理台。
- `ResidentView.Relay.Tests`：密文双快照、一次性配对和命令幂等测试。
- `scripts`：自包含发布、证书/服务/防火墙安装和可恢复卸载。

开发环境只有在显式将 `Relay:AllowInsecureDevelopment` 设为 `true` 时才允许无 TLS 启动；生产配置必须保持 `false`。

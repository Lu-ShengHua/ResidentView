# ResidentView Remote 部署手册

## 1. 前置条件

- 内网 ResidentView 电脑和跳板机为 Windows 10/11，二者拥有固定局域网地址。
- 跳板机安装 Tailscale，iPhone 加入同一 tailnet。
- 跳板机不得启用 Windows IP forwarding、Internet Connection Sharing 或 Tailscale subnet router。
- 首次联调只使用演示或脱敏数据。启用真实病例同步前，由部署负责人确认组织内部授权和留痕要求。
- iOS 工程需要 macOS、Xcode 16 或更高版本；TestFlight 还需要 Apple Developer 账号。

## 2. 构建并安装跳板服务

以普通 PowerShell 构建：

```powershell
cd relay\scripts
.\Publish-Relay.ps1
```

随后以管理员 PowerShell 安装。以下地址必须替换为真实固定地址：

```powershell
.\Install-Relay.ps1 `
  -PublishDirectory ..\publish `
  -LanAddress 192.168.10.20 `
  -ResidentViewComputerIp 192.168.10.10 `
  -LanInterfaceAlias Ethernet
```

安装脚本会：

- 创建本地 CA、跳板服务证书和内网代理客户端证书；
- 以自动启动和故障重启方式注册 `ResidentViewRelay` Windows Service；
- 将代理端口 7443 的防火墙来源限制为内网 ResidentView 电脑；
- 关闭指定局域网接口的 IP forwarding；
- 生成一次性内网配置包和随机代理令牌。

将 `Certificates\COPY-ONCE-INNER-SETTINGS.txt`、`relay-ca.pem` 和 `inner-agent.pfx` 通过批准的离线方式复制到内网电脑的受限目录。配置成功后，从跳板机删除 `inner-agent.pfx` 和一次性设置文件；跳板服务使用 LocalMachine 证书库中的运行证书和客户端证书指纹。

## 3. 配置 Tailscale

只发布回环端口，不使用 Funnel：

```powershell
tailscale serve --bg localhost:7444
tailscale serve status
```

在 tailnet policy 中将跳板机标记为专用节点，并只允许授权医生设备访问 TCP 443。策略应在 Tailscale 管理控制台验证后应用。禁止配置指向跳板机局域网网段的 subnet route。

WPF 管理台可以检查 Tailscale 在线状态、Serve 目标、内网代理心跳、快照版本和设备列表。

## 4. 配置内网 ResidentView

打开“设置 → 远程访问”，填写：

- `RELAY_AGENT_URL`：例如 `https://192.168.10.20:7443`；
- `RELAY_MOBILE_URL`：Tailscale Serve 显示的 `https://...ts.net` 地址；
- 安装脚本生成的代理标识和一次性随机令牌；
- `relay-ca.pem`、`inner-agent.pfx` 的内网本机路径和 PFX 密码；
- 勾选“启用远程查看”和“允许手机请求刷新”。

依次执行“保存并验证”“测试连接”“立即上传”。ResidentView 关闭窗口后缩入托盘，并配置为医生登录 Windows 时自动启动；明确选择“退出”才会停止内网代理。

首次启动会把旧 `data.json` 原子迁移为 `data.enc`。只有新文件完成写入且可以解密回读后才删除旧明文文件。密码、远程令牌和状态密钥保存在 Electron `safeStorage` 对应的 Windows 加密存储中。

## 5. 使用和配对 iPhone 网页版

首版移动端采用由跳板服务托管的 PWA，不需要 Apple Developer 账号。移动网页只从跳板服务的回环端口 7444 提供，并由现有的受限 HTTPS 入口访问；不得把 7444 直接开放到物理网卡。

1. 在 iPhone 上连接单位批准的受限网络或现有 tailnet。
2. 使用 Safari 打开跳板机现有的 HTTPS 地址。
3. 在 Safari 分享菜单中选择“添加到主屏幕”。
4. 打开内网 ResidentView 的远程设置；“手机访问地址”留空即可，点击“生成手机配对码”。
5. 在 iPhone 网页中点击“扫描配对二维码”，当面扫描并完成 Face ID/设备密码登记。
6. 配对后验证患者列表、详情、离线提示，以及单患者和全部刷新状态。

网页在浏览器中生成不可导出的设备签名密钥和 AES-GCM 数据密钥，并将离线快照保持为密文；跳板机仍不解密病例正文。浏览器平台的密钥保护和后台行为不等同于原生 Keychain，因此设备必须启用锁屏密码，禁止把浏览器数据同步、备份或调试权限授予无关人员。

配对二维码含端到端解密密钥，不得通过聊天、邮件或云盘转发。原生 SwiftUI 工程保留，待 Apple Developer 账号具备后再作为后续交付项恢复。

## 6. 验收与故障恢复

- 从非 tailnet 网络请求跳板机应失败；Tailscale Funnel 状态必须为空。
- 从 iPhone 无法访问跳板机所在局域网的其他地址。
- 停止内网端、跳板服务或 Tailscale 后，手机继续显示带时间戳的加密离线缓存，并显示离线状态。
- 重启后服务恢复，重复幂等刷新请求只执行一次。
- 刷新失败保留上一版快照，不生成截断快照。
- 撤销设备优先从内网 ResidentView 操作，以同时阻断令牌并轮换数据密钥。

卸载跳板服务：

```powershell
relay\scripts\Uninstall-Relay.ps1
```

卸载脚本保留密文数据和证书以便恢复；确认不再需要后再按本单位的数据销毁流程处理。

# 桌面运行、部署与 Win10 构建

## 从源码运行

需要 Windows 10/11 x64、Node.js 24 LTS、npm。当前 Electron 为 43 系列，Node 24 是项目本机已验证环境；package engines 的旧最低值不代表当前 Electron 开发版本应使用旧 Node。

```powershell
git clone https://github.com/Lu-ShengHua/ResidentView.git
cd ResidentView
npm ci
npm start
```

Electron 启动本机服务、主窗口、托盘。首次启动生成 `%APPDATA%\ResidentView`，打开“设置 → 院内接口”填写账户和地址（见 HOSPITAL_INTEGRATION.md），保存并验证后添加院内患者登记号。

纯网页合成数据演示：

```powershell
$env:DEMO_MODE = 'true'
npm run start:web
```

浏览 `http://127.0.0.1:3100`，添加 `MDEMO001`。这是演示数据，不访问医院。停止后 `Remove-Item Env:DEMO_MODE`。纯 Node 从 `RESIDENTVIEW_DATA_DIR` 或仓库根读取 .env，默认 DEMO_MODE 为 true；Electron 发行版模板 false，且从 AppData 读取，二者不要混淆。已有 AppData 配置在升级时保留。

## 设置及数据目录

| 位置 | 内容 |
| --- | --- |
| `%APPDATA%\ResidentView\.env` | 主进程写入的公共配置和 UI 偏好 |
| `%APPDATA%\ResidentView\credentials.bin` | Windows safeStorage 密文 |
| 安装目录 `ResidentView 凭据.txt` | 本机可迁移凭据文件，由当前设置逻辑维护；其中可有明文账户，保管在本机 |
| AppData 同名凭据镜像 | 升级后恢复配置 |
| `%APPDATA%\ResidentView\data.enc` | 加密患者缓存 |
| AppData logs | 本机排障日志 |

账户可以直接在应用设置填写，不要求用户手动实现外部密钥库。环境变量是另一个支持方式。院内 OAuth、CMIS 和病历账户仍需当地提供；克隆仓库不能代替账户开通。

## 验证

```powershell
npm test
& '.\node_modules\electron\dist\electron.exe' --no-sandbox --disable-gpu scripts/preview-order-timeline.cjs | Out-String
& '.\node_modules\electron\dist\electron.exe' --no-sandbox --disable-gpu scripts/preview-alert-preferences.cjs | Out-String
```

预览使用合成患者，写 outputs 下图片。前者检查长期图、散点坐标、注释避让、缺执行时间和 tooltip；后者检查关注指标同步。Relay 检查另执行 `npm run test:relay`，需要 .NET 10 SDK；iOS 需要 Mac/Xcode。

## 构建 Win10 x64 安装包

**只有用户明确要求安装包才执行**：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Build-Win10.ps1
```

也可以指定复制目的地：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Build-Win10.ps1 -CopyTo 'D:\Deliverables\ResidentView'
```

脚本读取 package.json 当前版本，不自动增加版本。版本升级应同步 package.json 和 package-lock.json。默认产物 `outputs/win10/ResidentView 住院患者看板 Setup <version>.exe`，复制到当前用户 `Desktop\DeskShare\互通\ResidentView Setup`，附 SHA-256 校验。

发布必须含 public 全部脚本/图标、shared 全部业务模块、remote、preload、server，以及 qrcode 等生产依赖；不得把依赖目录做成错误链接导致二维码模块缺失。构建采用明确文件清单的隔离暂存目录，绕过开发根目录历史包/异常临时文件夹的扫描问题。新克隆可直接用脚本，无需复制开发者历史 work 目录。

NSIS 支持安装目录选择、桌面/开始菜单快捷方式，卸载不删除 AppData。当前没有代码签名证书配置，不能把 builder 的 signing 日志当作受信任发行商签名证明。当前“一键更新”指数据刷新，不是自动升级安装程序。

## 验收和限制

安装后核对设置保留、患者更新、Na/K 正常带、重点选择、消息强调、助手、查房单、长期医嘱及短期点详情。真实院内页面必须在院内网络核对，演示成功不能证明某医院字段永远不变。Win7 配置仍保留，当前脚本只做 Win10 x64，不宣称 43 系列 Electron 可用于 Win7。

远程 PWA/Relay 另见 DEPLOYMENT.md，不把 3100 服务直接映射公网。

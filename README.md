# ResidentView 住院患者看板

给住院医师查房使用的 Windows 桌面软件，汇总主管患者的护理、生命体征、用药、影像、检验、入院记录、病程及备注，提供重要新结果提醒和紧凑查房单。医院业务只读，不开立或修改医嘱/病历。

当前桌面版本 **1.2.6**，需求整理日期 **2026-10-02**。主要交付为 **Win10/11 x64 Electron**；另有远程 PWA、Windows Relay 和保留的 iOS 原生工程。项目已经历多轮临床使用反馈，请接手 AI 先理解现有要求，再续作。

## 接手阅读顺序

1. [AGENTS.md](AGENTS.md)：工作约定、验证、被替代的历史需求。
2. [用户需求与验收](docs/PRODUCT_REQUIREMENTS.md)：完整阈值、颜色、布局和发布习惯。
3. [架构与代码入口](docs/ARCHITECTURE.md)：数据流、模块、缓存与偏好。
4. [桌面部署与 Win10 构建](docs/DESKTOP_DEPLOYMENT.md)：克隆到运行、账户设置和安装包。
5. [院内接口及已核实字段](docs/HOSPITAL_INTEGRATION.md)：具体内网地址、MES0005、时间语义。
6. [远程部署](docs/DEPLOYMENT.md)及[远程边界](docs/SECURITY.md)：手机/跳板需求时阅读。

文档区分实际验证与已知限制。公开仓库包含具体业务和集成说明，账户秘密及患者记录在本机配置，不带入 Git。

## 快速运行

安装 Node.js 24 LTS 和 npm：

```powershell
git clone https://github.com/Lu-ShengHua/ResidentView.git
cd ResidentView
npm ci
npm start
```

桌面首次建立 `%APPDATA%\ResidentView`，打开设置填写院内地址和账户。医院网络不可达时可先演示：

```powershell
$env:DEMO_MODE = 'true'
npm run start:web
```

浏览 `http://127.0.0.1:3100`，添加 `MDEMO001` 等合成登记号。停止后 `Remove-Item Env:DEMO_MODE`。纯网页不能代替 Electron 设置、托盘、助手和 Windows 凭据功能。

## 已实现功能

- 主管患者、跨科室导入、护理病区/床位、每日备注及单个/全部刷新。
- 7 日护理曲线；Na/K 分别显示 14 日曲线及正常范围色带。
- 患者页签：护理记录、医嘱、检查检验、病历、备注。
- 长期用药真实开立/停止区间，在用优先、剂型分组着色。
- 短期用药实际执行时间散点，药名引线避让，点/注释悬停详细医嘱。
- 15 项可勾选检验提醒，联动结果姓名行背景、重要消息轮播和查房单。
- 查房单最多 5 项重点化验，异常优先、正常可报、单行紧凑、附日期。
- 可选桌面助手：三个仅图标按钮、未读数量、顶部轮播。
- 院内代理经 Relay 到手机 PWA 的查看/刷新；iOS 工程需另在 Mac 验证。

## 验证与构建

```powershell
npm test
npm run test:relay
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/Build-Win10.ps1
```

Relay 测试需 .NET 10 SDK。构建脚本仅打入明确发布输入及生产依赖，排除缓存、历史安装包和临时目录。产物在 `outputs/win10`，并复制到当前用户桌面 `DeskShare\互通\ResidentView Setup`。

**只有用户明确要求安装包才构建。** 当前一键更新是患者数据刷新，不是软件自动升级。真实部署需要院内账户和网络，详细配置与排障见部署文档。

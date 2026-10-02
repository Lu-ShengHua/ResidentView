# 架构与代码入口

```text
Electron electron-main.js：设置、凭据、托盘、EMR 窗口、助手
  → require(server.js) → HTTP 127.0.0.1:3100
    → CMIS 护理、生命体征、位置
    → EMR OAuth / dc MES 患者、住院次、医嘱、影像
    → PRI 检验报告与 HTML 明细
    → 住院病历页面目录、正文
    → 预约系统补充影像状态
    → 增量合并 / 本机缓存 → public UI / remote agent
remote agent → mTLS Relay 7443 → 密文快照 → Tailscale HTTPS → PWA
```

`npm start` 为桌面，`npm run start:web` 只有 Node HTTP。医院业务只读；患者清单、备注和已读标记是本地操作。

| 代码 | 职责 |
| --- | --- |
| electron-main.js | 生命周期、设置 IPC、safeStorage、凭据迁移、登录启动、托盘、助手、EMR 窗口 |
| preload.js / pet-preload.js / emr-preload.js | 受限窗口桥接 |
| server.js | 院内查询、字段转换、增量更新、API、缓存、新消息 |
| compat-fetch.js / legacy-migration.js | 旧运行时 fetch、旧目录迁移 |
| public/index.html | 结构与脚本顺序 |
| public/app.js | 患者列表、导航、曲线、详情、消息、打印；历史重复函数以末定义为准 |
| public/clinical-ui.js | 临床界面增强 |
| public/workspace.js / workspace.css | 后加载布局和看板样式 |
| public/settings.js | 设置和关注指标复选框 |
| public/notification-alerts.js | 15 项规则、单位、类别、偏好，Node/浏览器共用 |
| public/electrolytes.js | 14 日 Na/K 提取与图表 |
| public/round-labs.js | 最新重点化验、最多 5 项和短文本打印 |
| public/order-model.js | MES0005 映射、身份、增量合并、分组、剂型 |
| shared/emr-orders.js | MES0005 分页、重复/截断检查 |
| public/order-timeline.js | 长期区间、医嘱 tooltip、短期图接入 |
| public/order-scatter.js | 实际执行 X 与点/引线/标签避让 |
| public/pet.* / assets/ | 助手、图标、未读、轮播 |
| public/result-notification-order.js | 新结果排序 |
| shared/patient-remarks.js / ui-preferences.js | 可测试备注、界面偏好 |
| shared/emr-session.js / emr-window.js | EMR 上下文和窗口 |
| remote/agent.js / shared/protocol.js | 会话、加密、配对、刷新 |
| relay/ | .NET 10 服务、WPF、PWA、部署脚本 |
| ios/ | 原生 SwiftUI；需 Mac/Xcode 验证 |

## 状态及错误语义

桌面固定 `%APPDATA%\ResidentView`：`.env`、`credentials.bin`、凭据镜像、`data.enc` 和 logs。旧 `data.json` 加密写入并成功解密回读后才删除。纯网页开发可用本地 data.json，不提交。

刷新增量合并，保留已读、备注和历史记录。部分源失败记日志并保留可用旧数据。住院次优先未出院 inpatient，CMIS 用对应 visit ID；EMR 登记号不等同六位 CMIS 病案号。

护理近 7 日，Na/K 和 PRI 检验近 14 日，医嘱不固定裁为近 7 日。开立、实际执行、计划执行、停止不能混为一谈。未知数字状态码不猜测。散点先固定 X，再按整个点/引线/标签包围区分配不冲突的行，布局可重复，不每次随机跳动。

`UI_ALERT_METRICS` 为 JSON ID 数组，未设置全选，`[]` 全关。主进程保存，`GET /api/alert-preferences` 标准化返回，浏览器 `residentViewAlertMetrics` 和 storage/自定义事件同步主窗口/助手；初始请求不能盖掉刚保存的选择。

## 验证

`test/*.test.js` 覆盖字段、身份、分页、坐标、碰撞、规则、打印、偏好、预约、EMR、缓存及协议。Electron `scripts/preview-order-timeline.cjs` 用合成患者检查两个图和悬停，`preview-alert-preferences.cjs` 检查偏好，预览输出在 outputs。

1.2.6 本机 Node 检查为 80 通过、1 跳过、0 失败；这不代表所有 Relay 环境或 iOS 已验收。

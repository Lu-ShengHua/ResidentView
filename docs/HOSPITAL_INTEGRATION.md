# 院内只读接口与已核实字段

这些地址来自项目原有院内集成资料和已验证访问，不是其他医院的通用地址。外网克隆后无法直接访问，须在院内网络部署并填写当地账户。2026-10-02 经用户授权 SSH 到院内 Windows 电脑完成 MES0005 只读字段核验，仓库只保留字段和结论，不记录 SSH 密码、真实病例号或返回病例正文。

## 地址及配置

| 设置变量 | 已知院内地址 / 含义 |
| --- | --- |
| EMR_API_BASE | `http://132.147.100.33:8001/emr` |
| EMR_DC_API_BASE | `http://132.147.100.33:8001/emr/dc` |
| EMR_WEB_BASE | `http://132.147.100.33/EMR` |
| CMIS_API_BASE | `http://172.27.104.4:8888/MinimaxJaxRs/api`；程序补 `/wsInterface` |
| INPATIENT_EMR_BASE | `http://132.147.100.13:7013`；`/Medical/Index`、`/Medical/GetCourse` 等由程序拼接 |
| PRI_LAB_BASE | `http://132.147.10.56/pri` |
| EMR_BUSINESS_FIELD_CODE | 院区业务域；此次核验为 `00001`，其他环境自行确认 |
| HOSPITAL_NO / EMR_ROLE / EMR_SYSTEM_CODE | 病历站医院代码、授权角色及系统代码，填写当地实际值 |
| CMIS_HOSPITAL_CODE | 护理系统院区代码；与 EMR 业务域并非同一字段 |

EMR 用户 `EMR_USERNAME/EMR_PASSWORD` 与 OAuth 客户端 `EMR_OAUTH_CLIENT_ID/EMR_OAUTH_CLIENT_SECRET` 是两组不同凭据；可以用 `EMR_AUTHORIZATION_BASIC` 代替客户端 Basic 拼接。在设置中填写，本地保存；网页不能得到授权密码或 Bearer token。

## 查询链路

1. POST `${EMR_API_BASE}/oauth/token`，password grant，Basic 客户端认证。
2. MES0031 根据 `hosPatRegNo` 查询患者，返回 `hdcPatientId`。
3. MES0002 获取住院次，优先未出院 inpatient，得到 `hdcEncId/hosEncId`。EMR 中也可同时有门诊，不能直接拿第一条门诊作为住院。
4. MES0005 查询医嘱；MES0012 查询影像。
5. dc POST 为表单：`params` 是 JSON `{data,page,rows}`，同时提交表单 `page/rows`；医院响应有 `code/message/data/pages/pageSize/recordsTotal`。当前每页 100，`shared/emr-orders.js` 读取全部页，重复分页或数量截断报错。

## MES0005：真实字段，不能再仅猜别名

| 原始字段 | 模型字段 | 语义 |
| --- | --- | --- |
| hdcOrdId / hosOrdId | 医嘱 identity | 系统唯一医嘱，不能只按药名去重 |
| orderCode / orderName | 名称和项目代码 | 原药名保留 |
| ordPriCode / ordPriDesc | group | `1.0`/长期医嘱；`0.0`/临时医嘱 |
| ordCatDesc / ordSubCatDesc | category | 如“西药”，用于识别药物 |
| orderDate + orderTime | timeline.start | 开立日期和时刻 |
| ordStopDate + ordStopTime | timeline.stop | 停止日期和时刻；未停止为空 |
| ordExecDate + ordExecTime | timeline.execution | **实际执行**时间，短期散点唯一时间来源 |
| ordReqExecDate + ordReqExecTime | timeline.plannedExecution | 计划/要求执行时间，不代表已执行 |
| medicineDosage | timeline.dose | 单次剂量，保留 0 和小数 |
| medDosUnitDesc | timeline.unit | g、mg、ug、ml、片、支等 |
| medUsageDesc | timeline.route | 口服、静点、雾化吸入、外用、滴鼻等 |
| medFreqDesc | timeline.frequency | 每日1次、每日2次等原描述 |
| ordDocName | timeline.doctor | **开立医生**，不是 ordStopDocName |
| ordStatusDesc | timeline.status | 执行、停止等原状态；没有通用数字码假设 |
| medDoseFormDesc | timeline.form | 剂型，可为空；颜色可据药名及途径辅助分类 |

此次核验某患者：29 条医嘱，12 条长期、17 条临时，7 条长期无停止日期；29 条均有剂量、单位、途径、频次、医生和开立日期/时刻。此前缺失不是接口不提供，而是漏映射 `medicineDosage/medDosUnitDesc/medUsageDesc/medFreqDesc/ordDocName`，已修正。

同一字段在不同院内版本可能变化，后续新增别名须在本机查实际响应后补测试。当前每条医嘱一组执行字段，不等同护理每次给药执行日志；扩展多次执行点前须找对应只读接口。

## 其他数据源

- CMIS `/wsInterface` 调用 `cmis.VitalSignsRec/getVitalSignsRec_All`，护理文字及位置分别使用 server.js 的相应查询。支持两护理账户推断病区，跨科室患者仍可导入。
- PRI `/ServiceWCF/ReportFormService.svc/SelectReport` 取近 14 日报告，`PreviewReportExtPageName` 取 HTML 明细。`parsePriLabHtml` 解析项目、值、单位、参考范围、异常和报告日期。报告页面标记与用户自选异常阈值是两件事。
- 住院病历首页提取 `span_index_fileid`，用其查询 Medical/Index 目录，再读取正文；首页 fileId 不等于入院记录文件 ID。不要补入未经核实的科室/病案号过滤，否则可能空目录。
- 影像报告无正文时向预约服务查询，用医嘱/申请 ID 或名称匹配，显示未预约、已预约日期、已查结果未出；排程患者 ID 优先 EMR 登记号。

## 排障

授权失败先分清 EMR 登录凭据和 OAuth 客户端凭据。医嘱空字段先检查此表而非凭空填值。患者更新失败查看 `%APPDATA%\ResidentView\logs\residentview.log`；预约另有专用日志。日志可能含病历标识，仅在本机核对，不作为公开示例。

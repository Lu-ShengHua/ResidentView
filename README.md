# ResidentView

院内只读患者信息聚合看板。它通过一个本地服务统一代理护理（CMIS）和 EMR 查询，浏览器不会接触任何密码或 Bearer Token。

## 启动

1. 桌面版首次启动会生成 `%APPDATA%\\ResidentView\\.env`；这里仅填写内网地址、院区与角色等非敏感配置。开发模式可复制 `.env.example` 为该文件。
2. `EMR_USERNAME`、`EMR_PASSWORD`、`EMR_OAUTH_CLIENT_ID` 与 `EMR_OAUTH_CLIENT_SECRET` 须由医院管理员通过安全的 Windows 环境变量或密钥库注入，切勿写入 `.env`、项目文件或安装包。OAuth 客户端凭据与 EMR 用户账户通常不同，需单独向 EMR 管理员申请。
3. 发行版默认 `DEMO_MODE=false`，只会连接院内真实只读接口。
3. 安装后从开始菜单打开“ResidentView 住院患者看板”。开发调试可执行 `node server.js` 并打开 `http://localhost:3100`。

## 已实现范围

- 以患者登记号（M 开头）添加并保存主管患者；
- 最近 7 日体温、心率、收缩压、舒张压的多患者趋势叠加；
- 单患者住院概览、入院记录/病程、近 7 天医嘱、影像和检验摘要；
- 一键更新全部患者，及单患者更新；
- CMIS 使用 `vitalsigns / cmis.VitalSignsRec / getVitalSignsRec_All` 查询；EMR 使用只读 OAuth 和 `MES0031 / MES0002 / MES0005 / MES0012`。

## 上线前需要医院信息部门确认

真实 EMR 的 MES0005、MES0023/0024/0026 返回字段因院内版本而异。请用浏览器网络面板或接口文档补全 `server.js` 中对应的解析器；系统不会调用任何写入、删除、医嘱修改或病历修改接口。

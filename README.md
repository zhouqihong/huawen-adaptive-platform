# 华文智配：海外华校教学资源智能适配平台

[![在线运行](https://img.shields.io/badge/在线运行-点击体验-0f766e)](https://huawen-adaptive.app.workbuddy.host/?sharecode=OJQ6OSYQPC)

## 在线体验

**[点击这里直接运行平台](https://huawen-adaptive.app.workbuddy.host/?sharecode=OJQ6OSYQPC)**

- 教师账户：`teacher@huawen.local`
- 资源管理员：`resource@huawen.local`
- 学校管理员：`admin@huawen.local`
- 项目管理员：`project@huawen.local`
- 演示账户统一密码：`Huawen2026!`

线上环境使用独立演示数据库，不包含开发电脑中的本地数据。请勿录入真实师生信息、未授权教材或其他敏感数据。该地址用于功能演示，不作为正式生产服务承诺。

## 项目简介

本平台面向海外华校教师、资源管理员和学校管理员，将获授权教材、课件、练习与校本模板转换为可编辑、可审核、可课堂使用的课时资源包。平台不训练通用基座模型，教师始终负责场景确认、修改、退回、终审和正式版本导出。

### 核心功能

- 学校工作区、成员角色、会话与数据隔离
- 资源权利确认与教学审核双重准入
- TXT、MD、DOCX、PDF、PPTX 资源上传与单元化
- 关键词、特征向量与 RRF 融合检索，保留来源引用
- 国别语言、学校规范、班级学情等八维场景配置
- 备课课件、分层练习、语言文化适配、质量校验四类任务智能体
- Init → Step → Poll 长任务、取消、重试、租约与步骤冲突控制
- 教师编辑、终审、版本管理、审计与 DOCX/PPTX/PDF 导出
- 需求调研、采用反馈、规则评价和本校数据导出
- 独立系统运维整库备份与生产演示账户防护

## 技术栈

React 18、TypeScript、Vite、Express、SQLite（better-sqlite3）、Zod、Vitest、Supertest、Playwright。

## 本地运行

要求 Node.js 22 或更高版本。

```bash
npm ci
```

复制 `.env.example` 为 `.env`。仅在本地演示环境中设置：

```dotenv
SEED_DEMO=true
```

启动开发环境：

```bash
npm run dev
```

访问 `http://127.0.0.1:5173`。开发服务器会将 `/api` 代理到 `http://127.0.0.1:3001`。

### 构建并通过单端口运行

```bash
npm run build
npm start
```

访问 `http://127.0.0.1:3001`。不要通过 `file:///.../index.html` 双击打开，前端模块、后端接口和数据库都需要 HTTP 服务支持。

## 验证命令

```bash
npm run typecheck
npm test
npm run test:e2e
npm audit --omit=dev
```

当前基线：18 项业务、安全与生产配置测试通过，6 项 Chromium 浏览器测试通过，生产依赖审计为 0 漏洞。

## 部署说明

- 服务读取 `PORT`，并可通过 `HOST=0.0.0.0` 监听部署平台地址。
- `package.json` 仅批准锁定版本 `better-sqlite3@11.10.0` 的安装脚本，用于生成对应平台的 SQLite 原生模块。
- 正式部署必须保持 `SEED_DEMO=false`，配置真实账户和 `SYSTEM_OPERATOR_EMAILS`，并按需设置 `TRUST_PROXY` 与 `ALLOWED_ORIGINS`。
- GitHub Pages 仅适合静态页面；本项目的在线演示由完整 Node.js HTTP 服务提供，入口见本文顶部链接。

## 目录结构

```text
src/client/       React 页面、组件与样式
src/server/       Express 接口、业务服务、数据库与导出
src/shared/       前后端共享类型
tests/            业务、安全、迁移与生产配置测试
e2e/              Playwright 浏览器测试
Plan/             实施计划与质量整改记录
requirements/     需求资料
```

## 边界与剩余风险

当前未接入真实外部模型，未配置时使用授权资源检索、本地模板与规则引擎。文件解析仍在主服务进程，多实例共享限流、自动备份调度、故障注入、备份恢复演练及 Firefox/Safari 验收尚待生产化补齐。Recall@10 与人工生成质量评价需要建立金标准集后再报告。

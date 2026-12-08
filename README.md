# 招商漏斗看板 · 阶段推进拖拽与超时提醒（E2E 用例交付）

本仓库交付第 2805 号需求的测试用例与可运行被测应用：React 18 + TypeScript + TDesign 的招商漏斗看板，外加 FastAPI + SQLAlchemy 2 + PostgreSQL 16（测试默认落地 SQLite）的阶段引擎后端，以及 6 个 Playwright E2E 用例与 9 个 pytest 接口用例。

看板把 5 个阶段（新线索 → 已联系 → 预约参观 → 方案报价 → 合同）排成列，卡片可用指针拖拽推进；推进必须经过后端阶段引擎校验，成功后写入阶段历史；跨阶段跳级被拒绝并回弹；阶段超时后由提醒任务向运营主管投递 outbox 消息。

## 覆盖的验收标准

| AC | 断言 | 用例 |
| --- | --- | --- |
| AC1 | 历史条数等于成功推进次数，每条含前后阶段、操作人、时间、停留时长 | `e2e/tests/01-stage-advance.spec.ts`、`backend/tests/test_stage_api.py` |
| AC2 | 跳级拖拽被拒绝（HTTP 409 `stage_skip_forbidden`），卡片回到原列，且不写入历史 | `e2e/tests/02-stage-skip.spec.ts` |
| AC3 | 阶段超时后运营主管恰好收到 1 条提醒（outbox 去重） | `e2e/tests/03-timeout-reminder.spec.ts` |
| AC4 | 瀑布流与看板同一阶段引擎，阶段一致 | `e2e/tests/04-waterfall-consistency.spec.ts` |

另外两个用例覆盖回退必须填写原因（`05-rollback-reason.spec.ts`）与刷新/重开标签页后的状态持久（`06-refresh-persistence.spec.ts`）。

## 目录结构

```
backend/            FastAPI 服务：阶段引擎、阶段历史、提醒 outbox、可控制业务时钟
  app/              clock.py stage_engine.py reminders.py serializers.py routes_sales.py routes_test.py
  tests/            pytest 接口用例
web/                TDesign 看板前端（拖拽、回退弹窗、历史弹窗、提醒面板）
e2e/                Playwright 用例、拖拽与接口辅助函数
docs/evidence/      用例真实运行截图与阶段一致性 JSON
```

## 依赖与锁定

- 前端与 E2E：`package.json` + `package-lock.json`（npm ci 严格按锁文件安装），Node.js 20 以上。
- 后端：`backend/requirements.txt`（FastAPI 0.115.6、SQLAlchemy 2.0.36、psycopg 3.2.3 等全部固定版本），`backend/requirements-dev.txt` 追加 pytest 8.3.4 与 httpx 0.28.1，Python 3.11。
- 浏览器：`npx playwright install chromium` 安装与 `@playwright/test` 1.61.1 匹配的 Chromium。

## 从零复现

```bash
# 1. 安装依赖（使用锁文件）
npm ci
npx playwright install chromium

# 2. 后端虚拟环境
python -m venv backend/.venv
backend/.venv/Scripts/python -m pip install -r backend/requirements.txt -r backend/requirements-dev.txt
# Windows 中文控制台（GBK 代码页）下 pip 可能因解码报 UnicodeDecodeError：
# 先设置 $env:PYTHONUTF8='1'; $env:PYTHONIOENCODING='utf-8' 再执行上面的 pip 命令

# 3. 接口用例（SQLite 临时库，自动建表与灌种子数据）
npm run test:api

# 4. 构建前端并跑全部 E2E（Playwright 自动拉起 uvicorn）
npm run e2e
```

`npm run e2e` 先用 Vite 构建 `web/dist`，再由 uvicorn 托管该静态目录，因此只需一个端口；Playwright 通过 `webServer` 自动启动后端并在结束时关闭。

### 用真实 PostgreSQL 16 复核

```bash
# 准备空库（示例库名 funnel_e2e）
psql -h <你的库地址> -U <用户> -c 'create database funnel_e2e'

# 通过环境变量切换数据库，其余不变
DATABASE_URL='postgresql+psycopg://<用户>:<口令>@<库地址>:5432/funnel_e2e' \
  RESET_DB_ON_START=1 npm run e2e
```

Windows PowerShell 写法：`$env:DATABASE_URL='postgresql+psycopg://...'; npm run e2e`。启动时 `RESET_DB_ON_START=1` 会先 drop 再建表并写入种子商机，便于反复运行。

## 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `DATABASE_URL` | `sqlite+pysqlite:///backend/var/funnel.db` | SQLAlchemy 连接串，可指向 PostgreSQL 16 |
| `ENABLE_TEST_API` | 关闭 | 打开 `/api/test/*` 控制面（重置场景、拨快业务时钟） |
| `RESET_DB_ON_START` | 关闭 | 启动时重建表结构，避免旧库缺列 |
| `APP_PORT` | `8010` | Playwright 与 uvicorn 使用的端口 |
| `WEB_DIST` | `web/dist` | 静态资源目录 |

E2E 通过 `ENABLE_TEST_API=1` 与 `/api/test/reset` 让每条用例从同一初始状态开始，并用 `/api/test/clock` 把业务时钟拨到阶段截止时间之后，因此超时提醒与停留时长的断言是确定值（例如 5 小时 = 18000 秒），不依赖机器真实时间。

## 用例与证据

| 用例 | 场景 | 截图 |
| --- | --- | --- |
| 01 | 拖拽 新线索 → 已联系 → 预约参观，校验历史与停留时长 | `docs/evidence/01-board-initial.png`、`01-board-advanced.png`、`01-history-dialog.png` |
| 02 | 拖拽跳到合同被拒，卡片回弹 | `02-skip-rejected.png` |
| 03 | 超时 1 小时后提醒任务写入 1 条提醒并标记已处理 | `03-timeout-reminder.png`、`03-reminder-handled.png` |
| 04 | 看板与瀑布流阶段一致 | `04-board-after-rollback.png`、`04-stage-consistency.json` |
| 05 | 回退原因为空时不可保存，填写后写入历史 | `05-rollback-empty-reason.png`、`05-rollback-saved.png` |
| 06 | 刷新与重开标签页后阶段、历史不变 | `06-after-reload.png` |

失败重试策略：`playwright.config.ts` 中 `retries: process.env.CI ? 2 : 1`，保留 trace、video、screenshot（`e2e/test-results/`），用 `npm run e2e:report` 打开 HTML 报告。

## 测试数据

种子数据全部为虚构：商机「示例科技 · 园区会员空间招商」，联系人「张三」，负责人「顾问 A」，金额 120000 元，阶段「新线索」，阶段超时提醒收件人为「运营主管」。不含任何真实电话、邮箱或个人信息。

## 已知限制

- 被测后端为需求所需的阶段引擎最小实现，依赖的 S3-SALES 组织/账号体系以固定的种子组织（org-demo-0001）替代，未接入真实鉴权。
- 拖拽使用指针事件（pointerdown/move/up）自实现，未引入第三方拖拽库；触屏与键盘可达性未覆盖。
- 提醒任务由工作台按钮手动触发，等价于定时任务入口；未实现真实邮件/短信通道，只写 outbox 表。
- 业务时钟通过 `/api/test/clock` 控制，仅在 `ENABLE_TEST_API=1` 时挂载，生产环境不暴露。
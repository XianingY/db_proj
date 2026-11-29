# Research Lab Manager · 同组协作指南

本仓库是数据库课程大作业的完整成果：D1 概念设计、D2 逻辑设计、D3 实现与验证，以及课程课件。这份指南供组员协作使用，交付材料见 [交付清单](5/output/README.md) 与 [应用说明](5/output/ProjDel3/README.md)。

第 17 组的第三阶段包含 13 张表、385 条样例记录、94 项自动化测试和 19 页中文报告，提交包共 62 个文件。

## 1. 快速启动

```sh
git clone --branch submission/deliverable-3-group-17 https://github.com/XianingY/db_proj.git
cd db_proj
sh start.sh
```

Windows 使用 Git Bash。浏览器打开 `http://localhost:8000/`。根目录的 `start.sh` 会调用 `5/output/ProjDel3/start.sh`。

- 有可用的 Docker daemon 时自动使用固化容器（Python 3.13 + PostgreSQL 18）；否则自动回退本机环境。
- 首次需要拉取 `postgres:18` 并构建应用镜像。中断后重跑同一命令会复用已下载的镜像层。
- 已就绪的环境**不会重复安装依赖、不会覆盖已有数据**；每人本地是独立实例（各自数据卷），不共享数据库。

| 命令 | 作用 |
| --- | --- |
| `sh start.sh` | 一键启动课堂演示网页 |
| `sh start.sh menu` | 中文三级终端菜单 |
| `sh start.sh demo` | 一次输出十项只读报表 |
| `sh start.sh test` | 全部自动化测试 |
| `sh start.sh check` | 环境与数据自检（含演示数据一致性） |
| `sh start.sh fresh <schema>` | 初始化一个全新的干净演示 schema（不覆盖默认库） |
| `sh start.sh stop` | 停止容器（数据卷保留） |
| `sh start.sh help` | 完整用法与运行时选择 |

## 2. 前置条件与运行时覆盖

| 路径 | 需要 | 不需要 |
| --- | --- | --- |
| Docker（推荐，自动选择） | Docker Desktop + Compose v2 | 本机 Python / PostgreSQL |
| 本机环境（自动回退） | Python 3.10+、PostgreSQL 14+（实测 18.7），uv 可选 | Docker |
| 手工排障 | 在 `5/output/ProjDel3/` 中运行 `sh scripts/bootstrap.sh` 可重建失效的 `.venv` | 手动逐个 pip 安装 |

```sh
LAB_RUNTIME=docker sh start.sh    # 强制容器
LAB_RUNTIME=native sh start.sh    # 强制本机
WEB_PORT=8080 sh start.sh         # 换端口
```

使用本机环境时，先启动 PostgreSQL，再按[应用说明](5/output/ProjDel3/README.md)设置 `LAB_DSN`。容器参数可在 `5/output/ProjDel3/` 中复制 `.env.example` 为 `.env` 后修改。`.env` 已列入 `.gitignore`，真实凭证请保存在本机。

## 3. 目录导览

| 路径 | 内容 |
| --- | --- |
| `1/` | D1：题目、概念结构报告（md/docx）、两张 EER 图与 drawio 源文件 |
| `3/` | D2：逻辑结构报告 docx、`create_tables.sql`、`ProjDel2.zip` |
| `5/ProjDel3-ResearchLabManager.pdf` | D3 题目原文（2 页） |
| `5/output/ProjDel3/` | 可运行程序、SQL、测试、报告、证据、演示材料 |
| `5/output/ProjDel3.zip` | 完整提交包，评分交付用 |
| `5/output/README.md` | 交付物清单 |
| `pdf/` | 16 份课程课件（ch1–11，含关系代数、FD/NF、模式分解） |
| `start.sh` | 仓库根入口（转发） |
| `README.md` | 本文件 |

`2/`、`4/` 为按要求不入库的个人作业，不在仓库内，不影响运行。本文件**不打进提交包**（打包脚本只扫描 `5/output/ProjDel3/`）。

## 4. 交付物速查

| 用途 | 文件 |
| --- | --- |
| 看报告 | `5/output/ProjDel3/第三次小组作业报告.pdf`（19 页）、`.docx`、`.md` |
| 交作业 | `5/output/ProjDel3.zip` |
| 环境、依赖、配置、手工命令 | `5/output/ProjDel3/README.md` |
| 演示 | `5/output/ProjDel3/docs/demo_guide.md`（评分点速查和 8–10 分钟流程）、`demo_script.md`（演示提纲与问答） |
| 验证证据 | `5/output/ProjDel3/evidence/`（`verification.json`、`unittest.log`、独立参考答案、截图） |
| 关系代数补充说明 | `5/output/ProjDel3/docs/relational_algebra.md`（报告附录 B 为字体兼容的等价写法） |

## 5. 协作约定

1. **生成报告**。`docs/build_report.py` 的 `report_blocks()` 统一生成 Markdown、Word 和 PDF。修改正文时先改生成脚本，再生成三种格式。
2. **文档校验**。`docs/verify_documents.py` 检查 Word 表格数（当前 16 张表）、PDF 的中文字体嵌入、文字边界和缺字。预期表格数从报告生成源计算。
3. **验证和打包**。按应用说明启动本机 PostgreSQL 并配置 `LAB_DSN`，确认 `psql` 可用后，在 `5/output/ProjDel3/` 下执行以下命令。Windows Git Bash 中把 `.venv/bin/python` 换成 `.venv/Scripts/python.exe`。
   ```sh
   sh scripts/bootstrap.sh
   LAB_RUNTIME=native sh start.sh check
   LAB_RUNTIME=native sh start.sh test
   .venv/bin/python -m pip install -r requirements-docs.txt
   .venv/bin/python docs/verify_submission.py
   .venv/bin/python docs/build_report.py
   .venv/bin/python docs/verify_documents.py
   .venv/bin/python docs/package_submission.py
   ```
4. **Docker 源码改动**：`start.sh` 为保持幂等不会自动 `--build`。改了 `research_lab/`、`SQL/`、`web/` 之后需在包目录执行 `docker compose up -d --build app`，否则容器仍运行旧镜像。
5. **演示数据**：默认 schema `research_lab_del3` 与 `evidence/sample_reference.json` 一致（13 表 / 385 元组）。课堂演示会增删数据，`sh start.sh check` 会提示漂移但**不会自动改写**。需要干净实例时，可运行 `sh start.sh fresh research_lab_demo2`，再用 `LAB_SCHEMA=research_lab_demo2 sh start.sh` 启动。
6. **凭证**。`.env.example` 和 Compose 中的 `local-demo-only-change-me` 用于本地演示。实际密码放在本机 `.env`、`PGPASSWORD` 或 `.pgpass` 中。
7. **提交规范**：英文 conventional commits（`type(scope): ...`），每个语义改动一个提交；提交与推送前先确认。`origin` 已关联，`main` 跟踪 `origin/main`。标签 `del3-submission` 指向较早的提交，本次交付使用 `submission/deliverable-3-group-17` 分支。

## 6. 常见问题

| 现象 | 处置 |
| --- | --- |
| 8000 端口被占用 | `WEB_PORT=8080 sh start.sh` |
| Docker Desktop 没启动 | 自动回退本机；或启动 Docker 后 `LAB_RUNTIME=docker sh start.sh` |
| `bootstrap.sh --check` 报 `.venv` 不可用 | 在 `5/output/ProjDel3/` 下运行 `sh scripts/bootstrap.sh` 重新准备本机环境 |
| 首次拉镜像慢或中断 | 重跑 `sh start.sh`，已下载层会复用 |
| 网页写操作返回 403 | 写请求只接受本机 Origin；用 `http://localhost:<port>/` 打开，不要用容器内网地址 |
| 报告生成失败 | 需中文字体 Songti（或 `LAB_REPORT_FONT` 指定 TTF）与 `requirements-docs.txt` 依赖 |
| 想释放容器资源 | `sh start.sh stop`，数据卷保留，下次 `sh start.sh` 直接复用 |

## 7. 期末演示

- 按课程通知预约现场演示时段。
- 演示前跑 `sh start.sh check`，按 [演示指南](5/output/ProjDel3/docs/demo_guide.md) 操作（约 8–10 分钟），讲解和常见问答见 [演示提纲](5/output/ProjDel3/docs/demo_script.md)。
- 先用 SHA-256 核对建表脚本，再演示终端菜单与网页。讲报表时说明等额资助分别计入、合著论文去重、结束日期严格早于截止日，以及导师并列第一时如何返回结果。

---

先查本文件，需要细节再看 `5/output/ProjDel3/README.md`；命令不确定时运行 `sh start.sh help`。

# 科研实验室管理系统

这是数据库课程第三阶段的交付目录。程序提供终端菜单和本机网页，可以维护成员、项目及装置使用记录，并查询资助与论文情况。

## 启动

解压 `ProjDel3.zip` 后进入解出的 `ProjDel3` 目录。Windows 使用 Git Bash，macOS 和 Linux 使用系统终端。

```sh
sh start.sh        # 启动网页
sh start.sh menu   # 打开终端菜单
sh start.sh demo   # 按样例参数运行十项查询
sh start.sh check  # 运行测试并核对样例数据
```

网页默认地址为 [http://localhost:8000/](http://localhost:8000/)。
本机方式的网页服务在前台运行，另开终端即可执行菜单或自检。只读演示会一次输出全部报表，便于现场自检和保存日志。

### Docker 方式

启动 Docker Desktop 或 Docker Engine，确认支持 `docker compose`，再运行 `LAB_RUNTIME=docker sh start.sh`。首次启动会构建应用镜像并启动 PostgreSQL 18。再次启动时会使用原来的数据库数据卷。

网页端口可用 `WEB_PORT=8080 sh start.sh` 修改。也可以复制 `.env.example` 为 `.env`，在文件中设置端口、数据库名和用户。执行 `sh start.sh stop` 停止容器，数据卷会保留。

### 本机 PostgreSQL 方式

安装 Python 3.10 或更新版本、PostgreSQL 14 或更新版本。先启动 PostgreSQL，再按本机设置填写连接串。

```sh
export LAB_DSN='host=127.0.0.1 port=5432 dbname=postgres user=postgres'
LAB_RUNTIME=native sh start.sh
```

示例中的数据库和用户名按本机修改。需要密码时，可以用 PostgreSQL 的 `.pgpass`，也可以在当前终端设置 `PGPASSWORD`。

首次启动会准备 `.venv`、安装运行依赖并导入样例。Windows 虚拟环境的解释器位于 `.venv/Scripts/python.exe`，macOS 与 Linux 位于 `.venv/bin/python`。若只检查已配置的环境，可运行 `sh scripts/bootstrap.sh --check`。手工执行独立 SQL 文件时需要 `psql`。

## 建库和更换样例

默认 schema 为 `research_lab_del3`。初始样例包含 13 张表、385 条记录。启动会复用已有数据。彩排过程中修改了样例时，可以另建一个 schema。

```sh
sh start.sh fresh research_lab_demo2
LAB_SCHEMA=research_lab_demo2 sh start.sh
```

初始化需要数据库账号具有创建 schema 及其对象的权限。在虚拟环境中也可直接执行 `python app.py --schema research_lab_demo2 --init`。

| 变量 | 用途 |
| --- | --- |
| `LAB_RUNTIME` | `auto` 自动选择，`native` 本机，`docker` 容器 |
| `LAB_DSN` | 本机 PostgreSQL 连接串，默认 `dbname=postgres` |
| `LAB_SCHEMA` | 应用所用的 schema，默认 `research_lab_del3` |
| `WEB_PORT` | 网页端口，默认 `8000` |

## 操作例子

| 菜单 | 可以做什么 | 可以试的输入 |
| --- | --- | --- |
| 项目与成员 | 管理成员、项目及参与关系。查看项目状态、按资助查成员、查同项目指导关系 | 项目 P005、资助 G001 |
| 设备使用 | 管理设备、装置及使用记录。查看装置状态、当前使用者和进行中的项目 | 设备 E001 |
| 资助与成果 | 查询资助前五、导师成果、专业和年份、结束日期以及学生发文年份 | 截止日期 2025-01-01 |

新增学生时同时填学生资料，并选择至少一个已有项目。修改时留空保留原值，可空字段输入 `NULL` 清除。删除前须输入 `DELETE` 确认。仍担任负责人的成员需要先更换项目负责人。设备使用时刻填写北京时间，格式为 `YYYY-MM-DD HH:MM:SS`。

网页和终端使用相同的写入和查询函数。网页修改只提交改动的字段，勾选“清除此项”可清空可选字段。更换项目负责人时会同步参与角色，原负责人保留参与记录和工时。操作顺序见 [演示指南](docs/demo_guide.md)，演示时的说明见 [演示提纲](docs/demo_script.md)。

### 报表统计规则

- 经费按资助记录相加，同金额的两笔资助分别计入。
- 导师报表按论文编号去重，统计所有类型被指导者的成果，列出全部并列第一的导师。
- 同专业学生合著在同一专业、同一年内只算一篇。跨专业合著分别计入相关专业。年度榜单按论文编号在全年范围去重。
- 截止日期报表列出已完成且结束日期早于该日的项目。无资助的项目显示 0 笔。
- 装置使用报表列出使用者参加的进行中项目。项目开始日期须不晚于查询当日（北京时间）。现有使用记录保存成员和装置编号，没有单独记录本次使用对应的项目。

## 文件清单

| 位置 | 内容 |
| --- | --- |
| `第三次小组作业报告.pdf` | 正式报告，包含建库、关系表、三组菜单、十项查询和测试 |
| 同名 `.docx`、`.md` | 同一报告的可编辑版本 |
| `SQL/` | 建表、约束、样例数据、十项独立查询及视图 |
| `app.py`、`research_lab/`、`web/` | 程序入口、数据操作、报表和网页 |
| `tests/`、`evidence/` | 自动化用例、样例参考结果、日志和截图 |
| `docs/` | 演示步骤、实现记录和关系代数说明 |

## 检查结果

`sh start.sh test` 运行 94 项测试。`sh start.sh check` 还会比较当前 schema 中的表计数和报表结果。彩排增删过数据时，自检可能提示有差异。

若要直接执行 SQL 报表，可在默认示例实例上运行下面的命令。

```sh
PGOPTIONS='-c search_path=research_lab_del3' psql -d "${LAB_DSN:-dbname=postgres}" \
  -v ON_ERROR_STOP=1 -v project_id=P005 -v grant_id=G001 \
  -v equipment_id=E001 -v end_before=2025-01-01 -f SQL/04_report_queries.sql
```

## 更新报告和提交包

正文和排版在 `docs/build_report.py` 中维护。修改后重新生成三种格式，再检查和打包。需要刷新运行日志时，先运行 `python docs/verify_submission.py`，该命令需要 `psql`。

```sh
python -m pip install -r requirements-docs.txt
python docs/build_report.py
python docs/verify_documents.py
python docs/package_submission.py
```

生成 PDF 时需要中文 TrueType 字体。可用 `LAB_REPORT_FONT` 指定正文用的字体，`LAB_REPORT_FONT_BOLD` 指定标题字体。随包 PDF 已嵌入所用字体。

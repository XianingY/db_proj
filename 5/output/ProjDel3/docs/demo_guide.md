# 课堂演示流程（约 8–10 分钟）

本文件按顺序列出现场操作，演示时可配合 `demo_script.md` 里的说明。

## 演示内容与报告位置

| 题目要求 | 演示动作 | 报告章节 | 可核对的证据 |
| --- | --- | --- | --- |
| 本阶段目标、实例创建、应用开发 | 开场说明；`sh start.sh` 一键启动 | 第 1–3 节 | README、start.sh、docker-compose.yml |
| 相对 D2 的结构修订 | 模式页 13 表 / 14 外键；说明预算 USD 约定 | 第 2.1 节 | SQL/01 与 D2 DDL 的 SHA-256 一致性 |
| 课程理论：函数依赖与范式 | 说明子类表、复合键、全键表的 BCNF 判断 | 附录 D.1 | SQL/01_create_tables.sql |
| D1 图外约束在 D3 落实 | 三名上限、拒绝违规删除、装置状态同步 | 表 1、第 5.2 节 | [约束 SQL](../SQL/02_integrity.sql)、[测试日志](../evidence/unittest.log) |
| 菜单 1：成员/项目 CRUD 与 3 项查询 | 菜单一操作 | 第 3.2、4.1 节 | [终端记录](../evidence/menu_demo.txt)、[项目 CRUD 测试](../evidence/unittest.log)中的 `test_project_crud_from_terminal` |
| 菜单 2：设备/使用 CRUD 与 2 项查询 | 菜单二操作 | 第 3.2、4.1 节 | [查询输出](../evidence/demo_reports.txt)、[设备与使用 CRUD 测试](../evidence/unittest.log)中的 `test_equipment_and_usage_crud_from_terminal` |
| 菜单 3：五项统计 | 逐项运行报表 | 第 4.2—4.6 节 | [查询输出](../evidence/demo_reports.txt)、[独立查询 SQL](../SQL/04_report_queries.sql) |
| 样例充足、程序必须能运行 | 在关系模式页查看各表行数，运行 `sh start.sh check` | 第 2.2、5.1 节 | [验证结果](../evidence/verification.json)、[包内文件清单](../evidence/package_manifest.json) |
| 困难与解决理由 | 收尾一分钟复述 | 第 5.2 节 | 报告第 5.2 节 |
| 菜单驱动、不必做复杂 GUI | 明确终端为主、网页仅投影辅助 | 第 1、3 节 | demo_script.md 对应问答 |
| 期末现场演示 | 本流程 8–10 分钟 | 第 3.1 节 | demo_guide.md、demo_script.md |
| 关系代数与 SQL | 说明查询用到的选择、投影和分组 | 附录 B | docs/relational_algebra.md |

## 准备

解压提交包并进入 `ProjDel3` 目录。Windows 用 Git Bash，macOS 和 Linux 用系统终端。先执行 `sh start.sh` 并打开程序显示的网页地址，默认是 `http://localhost:8000/`。本机启动时保留网页所在终端，另开一个终端进入相同目录运行下列命令。

```sh
sh start.sh check                    # 运行 94 项测试，核对样例计数和报表
sh start.sh demo                     # 一次输出十项只读报表，无需按键
sh start.sh menu                     # 打开交互终端菜单
sh start.sh fresh research_lab_demo2 # 彩排后可新建干净的演示库
```

要用新库演示时，以 `LAB_SCHEMA=research_lab_demo2 sh start.sh` 启动网页，终端也使用同一个 `LAB_SCHEMA`。如果本机模式的环境出错，可先运行 `sh scripts/bootstrap.sh --check`，需要重建环境时去掉 `--check`。虚拟环境就绪后，Windows 手工运行 `.venv/Scripts/python.exe app.py --web`，macOS 和 Linux 运行 `.venv/bin/python app.py --web`。打开终端菜单时省略 `--web`。

**网页版（投影推荐）**：侧栏选择「关系模式」，悬停表名查看外键 →
在「项目与成员」的成员表新增一名学生再删除（演示 DELETE 确认与回滚提示）→ 在业务页面更换项目、资助或日期 X 后重新查询 →
「测试记录」页可以查看用例数和样例数据的行数。可以先在网页查询，再用终端演示新增、修改和删除。

**终端宽度**：建议不窄于 100 列。表格按终端宽度自适应——同项目指导关系这类 8 列报表在 100 列下是正常的多行表格，在 80 列下会折表头，太窄时退化为逐条竖排。交互终端下长结果会分页，回车继续、`q` 回车跳过；演示前可先按一次 `q` 熟悉操作，避免现场翻页打断节奏。

## 一、项目与成员（约 3 分钟）

1. 主菜单 1 → 成员管理 → 查询，输入 `S001`；回去项目查询，输入 `P005`。
2. 项目状态输入 `P001`：completed，结束于 2023-12-31。
3. 按资助输入 `G001`：9 名成员。展示同项目指导关系。
4. 成员新增 `DEMO_STU` / 演示学生 / student / 2025-01-01；子类输入 `DEMO2025` / 硕士 / 计算机科学；项目 `P007` / 研究助理 / 6 / n。
5. 修改 DEMO_STU 姓名，其余留空；删除 DEMO_STU，确认 DELETE。
6. 试删除 F001：仍任项目负责人，拒绝；再次查询 F001 证明未丢数据。
7. 项目 CRUD（约 1 分钟；时间紧可只做新增 + 删除，修改口头说明）：项目管理 → 2 新增 `DEMO_PRJ` / 演示项目 / 2025-01-01 / 结束日期留空 / 365 / active / 负责人 `F001`（自动补负责人参与）→ 3 修改状态为 `paused`，其余留空保留原值 → 4 删除并输入 `DELETE`。三项与成员走同一事务层，删除前显示对象并清理参与/资助。

## 二、设备（约 2–3 分钟）

1. 主菜单 2 → 状态 → `E001`：两台装置均使用中；当前用户四名，展开 active 项目后五行，S004 没有 active 项目仍保留。
2. 新增设备 `DEMO_EQ` / 演示仪器 / 仪器 / demo_manual.pdf；第一台装置 `01` / 2020-01-01 / available。
3. 新增使用 `DEMO_USE`，成员 S001，设备 DEMO_EQ，装置 01。开始时刻填写当前北京时间往前一小时，格式为 `YYYY-MM-DD HH:MM:SS`。结束留空，目的填课堂演示。
4. 查询设备状态：in_use。修改 DEMO_USE 的结束时刻为已经过去、但晚于开始的时刻，状态恢复 available。
5. 修改使用目的，然后删除使用；修改设备名称，然后删除设备。全部需要 DELETE 确认。
6. 若需展示三人上限，用上面的虚拟环境解释器执行 `-m unittest discover -s tests -p test_concurrency.py -v`。Docker 模式可执行 `docker compose exec -T app python -m unittest discover -s tests -p test_concurrency.py -v`。已有两名使用者时，第三人成功提交，第四人等待后被拒绝。

## 三、五项统计（约 2 分钟）

依次运行主菜单 3 的选项 1–5：

- Top5：P005 = 1000000.75 USD，随后 P002、P001、P006、P003。
- 最多成果导师：F001、F002，各 16 项，体现全并列及共同作者去重。
- 专业/年份统计：22 个有成果的分组；解释跨专业共同作者的计数。
- 截止 `2025-01-01`：P009=0、P001=3、P002=2、P003=2。P004 恰在该日结束，不纳入。
- 年度 Top3：2025=7、2024=6、2023=5。

## 四、证据与收尾

用 `psql` 连接演示所用的数据库，执行 `\dv research_lab_del3.*` 可展示 [四个只读视图](../SQL/05_views.sql)。如果使用另一个 schema，把命令里的 `research_lab_del3` 换成实际名称。十项报表直接查询基表。

收尾时展示 [测试日志](../evidence/unittest.log)、[验证结果](../evidence/verification.json) 和 [样例数据 SQL](../SQL/03_sample_data.sql)。通过菜单删除本次演示新增的记录，然后选择 0 退出。演示时段按课程通知预约。

## 五、现场故障速查

| 现象 | 处置 |
| --- | --- |
| `--web` 报端口占用 | 运行 `WEB_PORT=8080 sh start.sh`，然后打开程序显示的地址 |
| 启动报数据库未初始化 | `sh start.sh` 只初始化缺失 schema，不覆盖已有；手工排障用 `sh scripts/bootstrap.sh` |
| PostgreSQL 没起 | Docker 模式先启动 Docker。用本机模式时，先启动 PostgreSQL，再按 [启动说明](../README.md) 设置 `LAB_DSN` |
| 终端表格折行难看 | 窗口拉宽到 ≥100 列；网页版不受终端宽度影响 |
| 网页打不开 | 确认服务仍在运行；地址以服务打印的为准，默认仅本机可达 |

## 六、备用演示录像

可以按下表提前录制一段 5–6 分钟的演示录像，现场设备或网络出问题时备用。

| 段 | 时长 | 画面与口播 |
| --- | --- | --- |
| 1 关系模式 | 0:00–0:40 | 网页的「关系模式」页；说明第二阶段的 13 张表和 14 个外键为何保留 |
| 2 完整性 | 0:40–2:00 | 试删 F001 被拒；E001 当前使用者与三名上限 |
| 3 统计 | 2:00–4:00 | Top5、导师并列、日期严格小于、Top3 年份 |
| 4 验证 | 4:00–5:00 | 验证页 94 项测试、385 元组、数据一致性 |

录制建议：1080p、终端字号 ≥16、关闭通知与聊天窗口；不要录到本机用户名、绝对路径或无关文件。

# 第三阶段实现记录

对照前两阶段设计，我们核对了 13 张表和 14 个外键。第三阶段沿用第二阶段的表和字段，给数据库补上了跨表约束，并用 Python 和 psycopg 实现终端菜单和网页。资助金额按第三阶段题目以美元计。

| 文件 | 内容 |
| --- | --- |
| [建表 SQL](../SQL/01_create_tables.sql) 和 [约束脚本](../SQL/02_integrity.sql) | 创建表和索引。事务提交前检查成员分类、项目参与、作者和装置关联，并检查同一装置的使用人数上限。 |
| [样例数据](../SQL/03_sample_data.sql) | 为每张表填充数据，涵盖零资助、共同作者、历史使用和当前使用等情况。 |
| [独立查询 SQL](../SQL/04_report_queries.sql) 和 [程序查询](../research_lab/reports.py) | 实现十项查询。样例输出与参考结果逐行比对。 |
| [数据库连接](../research_lab/db.py)、[业务操作](../research_lab/service.py)、[终端菜单](../research_lab/cli.py) 和 [网页接口](../research_lab/web.py) | 连接数据库、读取参数并执行操作。涉及多张表的修改在同一事务内完成，违反约束时整笔撤销。 |

测试在临时 schema 中建库，按保存的菜单输入核对操作，并检查报表、数据约束和并发写入。结果见 [测试日志](../evidence/unittest.log) 和 [验证结果](../evidence/verification.json)。现场操作顺序见 [演示指南](demo_guide.md)。

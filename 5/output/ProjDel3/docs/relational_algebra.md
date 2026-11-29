# 三项查询的关系代数写法

本文件是报告附录 B 的完整符号版本。依据课件 `pdf/06(1)-RelationalAlgebra.pdf`：
第 4 页把选择记作 `σC(R)`，投影记作 `π`，连接记作 `⋈`；课件后段把分组聚集记作
script-F `ℱ`（PDF 文本提取为 `F`，例如 `T ← DNO F COUNT(SSN), AVERAGE(SAL) (EMPLOYEE)`），
通用教材把同一运算记作 `γ`，两者同义。本报告为兼容嵌入的中文字体，正文用 `γ`
并以 `JOIN` / `LEFT OUTER JOIN` 文字替代连接符；本文件保留标准 Unicode 记号。

| 记号 | 运算 | SQL 对应 |
| --- | --- | --- |
| `σ<C>` | 选择 | `WHERE` |
| `π<...>` | 投影 | `SELECT` 列表 |
| `⋈<cond>` | θ 连接 | `JOIN ... ON ...` |
| `⟕<cond>` | 左外连接 | `LEFT JOIN ... ON ...` |
| `γ<groups; agg → name>` / `ℱ` | 分组聚集 | `GROUP BY` + `SUM` / `COUNT(DISTINCT ...)` |
| `ρ<...>` | 重命名 | `AS` |

式中的 `:name` 表示输入参数。程序执行 SQL 时用 psycopg 绑定到 `%s`。

## B.1 项目状态：选择、投影与连接

对应 `project_status`（报告第 4.1 节、附录 A.1）。

```text
π<project_id, title, status, start_date, end_date,
   planned_duration_days, leader_id, full_name>(
  σ<project_id = :project_id>(
    research_project ⋈<leader_id = member_id> lab_member
  )
)
```

- `⋈<leader_id = member_id>` 即 `JOIN lab_member leader ON leader.member_id = p.leader_id`；
  `full_name` 来自负责人所在成员行，SQL 中重命名为 `leader_name`。
- `σ` 对应 `WHERE p.project_id = %s`，`π` 对应 `SELECT` 列表。关系代数只描述结果集合，
  不含显示顺序；该查询最多返回一行。

## B.2 资助总额 Top5：分组聚集与左外连接

对应 `top_funded_projects`（报告第 4.2 节、附录 A.6）。

```text
γ<project_id, title; SUM(budget) → total_funding_usd>(
  research_project ⟕<research_project.project_id = research_grant.project_id> research_grant
)
```

- `⟕` 保留没有资助的项目，SQL 用 `COALESCE(SUM(g.budget), 0)` 把空和转成 `0`。
- 必须是 `SUM(budget)` 而不是 `SUM(DISTINCT budget)`：两笔金额相同的资助要分别计入。
- `ORDER BY total_funding_usd DESC, project_id ASC` 与 `LIMIT 5` 是 SQL 对排序和截断的
  扩展，关系代数的结果是无序集合，因此不写进 `γ`；第五名并列时按项目编号截断，不扩展。

## B.3 专业 / 年份学生成果：分组去重计数

对应 `student_publications_by_major_year`（报告第 4.4 节、附录 A.8）。

```text
γ<major, publication_year; COUNT_DISTINCT(publication_id) → publication_count>(
  student ⋈<member_id> authorship ⋈<publication_id> publication
)
```

- `COUNT_DISTINCT` 对应 `COUNT(DISTINCT p.publication_id)`：同专业多名学生合著只计一次，
  跨专业成果在每个相关专业分别计一次，因此各专业数量之和可以大于全局学生成果数。
- 查询输出 22 个非空分组。导师报表在聚集后保留全部并列第一，见报告第 4.3 节。学生年度排名在全年范围去重，再排序取前三，见报告第 4.6 节。

## 查询对应的课程内容

分别覆盖 `σ`/`π`/`⋈`、`⟕`/`γ`、`γ` 去重计数，分别用到关系代数课件的基本运算及
`08-09(3)-SQLComplexQueries` 中的聚集、外连接和去重。十项查询的 SQL 可查报告附录 A，
逐行结果以 `evidence/verification.json` 与 `evidence/sample_reference.json` 为准。

> 字体说明：报告 PDF 使用嵌入 Songti 字体，不含 `⋈`(U+22C8)、`⟕`(U+27D5) 与
> `ℱ`(U+2131) 字形；若直接写入会渲染成缺字。因此报告附录 B 用等价文字记号，
> 本文件保留标准 Unicode 版本，两者语义一致。`docs/verify_documents.py` 已加入
> PDF 文本缺字检查，防止后续改动重新引入该问题。

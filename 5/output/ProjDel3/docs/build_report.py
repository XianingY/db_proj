"""Generate the Chinese D3 report from verified evidence and the actual program SQL."""
import json
import os
import sys
import textwrap
from html import escape
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
import re
import unittest

from research_lab.reports import REPORTS

GROUP_LABEL = '第 17 组'

# 测试分类标签，键是 tests/ 下的模块名；数量由 unittest 实际发现得到，
# 不在文档里手写，避免新增测试后报告数字漂移。
TEST_CATEGORY_LABELS = [
    ('test_application', '数据库业务测试',
     '成员/项目/设备/使用/资助/成果生命周期；缺少关系、负责人、三人上限、重叠、未来、退役、指导、闰日、学号/主键/NaN 等'),
    ('test_cli', '终端交互测试',
     '三个菜单与统计，成员/项目/设备/使用 CRUD，失败回滚继续操作，空参列全量、只读演示与 EOF/无效选项'),
    ('test_concurrency', '双连接并发测试',
     '两人已占用，第三人持锁，第四人在独立会话等待；第三人提交后第四人以 23514 拒绝'),
    ('test_display', '终端显示测试',
     'CJK/ASCII 折行与硬切分、列宽预算、标签与提示分离、窄屏竖排兜底、空结果与管道不分页'),
    ('test_reports', '报表与结构测试',
     '十项逐行参考比对（含动态生成用例）、数据计数、13 PK/14 FK、全零导师、相同金额、合著/并列年度、参数绑定、active 过滤、附加视图、TRUNCATE 防护'),
    ('test_web', '课堂网页测试',
     '元数据与计数、静态页与路径穿越防护、查询与搜索、十项报表逐行一致、组合新增、违规回滚、请求结构/Origin/长度校验、连接释放与受保护删除'),
]


def test_category_counts():
    """用 unittest 发现机制统计每个测试模块的真实用例数（含 setattr 动态用例）。

    只加载模块、不执行用例，setUpClass 中的建库不会在此阶段发生，因此本函数
    不连接 PostgreSQL，可在生成报告时安全调用。
    """
    loader = unittest.TestLoader()
    suite = loader.discover(str(ROOT / 'tests'))
    counts = {}

    def walk(node):
        for item in node:
            if isinstance(item, unittest.TestSuite):
                walk(item)
            else:
                module = item.__class__.__module__
                counts[module] = counts.get(module, 0) + 1

    walk(suite)
    return counts


def foreign_key_rows():
    """直接从随包 DDL 解析 14 个外键，报告内容与 SQL/01_create_tables.sql 同源。

    DDL 中 FOREIGN KEY 与 REFERENCES 分写在两行，因此按整段文本匹配，
    再用匹配位置向前回溯最近的 CREATE TABLE 确定来源表。
    """
    ddl = (ROOT / 'SQL' / '01_create_tables.sql').read_text(encoding='utf-8')
    rows = []
    for match in re.finditer(
            r'CONSTRAINT\s+(\w+)\s+FOREIGN KEY\s*\(([^)]+)\)\s*'
            r'REFERENCES\s+(\w+)\s*\(([^)]+)\)', ddl):
        name, columns, ref_table, ref_columns = match.groups()
        head = ddl.rfind('CREATE TABLE', 0, match.start())
        table_match = re.search(r'CREATE TABLE\s+(\w+)', ddl[head:head+80])
        rows.append([table_match.group(1), name, columns.replace(' ', ''),
                     ref_table, ref_columns.replace(' ', ''), 'NO ACTION'])
    if len(rows) != 14:
        raise RuntimeError(f'外键解析数量异常：{len(rows)}，应为 14')
    return rows


def schema_columns():
    """Parse SQL/01_create_tables.sql into (table, column, type, nullable, keys) rows.

    The dictionary in the report is derived from the same DDL that creates the
    database, so it cannot drift away from the actual schema. CHECK details are
    intentionally left to the DDL text; this table marks PK / UQ / FK only.
    """
    ddl = (ROOT / 'SQL' / '01_create_tables.sql').read_text(encoding='utf-8')
    rows = []
    for block in re.finditer(r'CREATE TABLE\s+(\w+)\s*\((.*?)\n\);', ddl, re.S):
        table, body = block.group(1), block.group(2)
        tags = {}
        for line in body.splitlines():
            for pattern, tag in ((r'PRIMARY KEY', 'PK'), (r'UNIQUE', 'UQ'), (r'FOREIGN KEY', 'FK')):
                match = re.match(r'\s*CONSTRAINT\s+\w+\s+' + pattern + r'\s*\(([^)]+)\)', line)
                if match:
                    for column in match.group(1).split(','):
                        tags.setdefault(column.strip(), []).append(tag)
        for line in body.splitlines():
            if line.strip().startswith('CONSTRAINT') or not line.strip():
                continue
            match = re.match(
                r'\s*(\w+)\s+([A-Za-z]+(?:\([^)]*\))?(?:\s+WITHOUT TIME ZONE)?)'
                r'(\s+NOT NULL)?\s*,?\s*$', line)
            if not match:
                continue
            column, type_name, not_null = match.group(1), match.group(2), match.group(3)
            marks = tags.get(column, [])
            rows.append([table, column, type_name, '否' if not_null else '是',
                         '/'.join(marks) if marks else '—'])
    return rows


def index_rows():
    """The six query indexes with the access path each one serves."""
    purpose = {
        'ix_participation_project': '按项目列参与成员、给定资助查成员',
        'ix_grant_project': '项目资助汇总与 Top5 分组',
        'ix_authorship_publication': '按成果统计作者、导师成果去重',
        'ix_mentorship_mentor': '按导师汇总被指导者成果',
        'ix_usage_device_time': '当前使用者与使用区间重叠检查',
        'ix_usage_member': '按成员查询使用记录',
    }
    ddl = (ROOT / 'SQL' / '02_integrity.sql').read_text(encoding='utf-8')
    rows = []
    for match in re.finditer(r'CREATE INDEX\s+(\w+)\s+ON\s+(\w+)\s*\(([^)]+)\)', ddl):
        name, table, columns = match.group(1), match.group(2), match.group(3)
        rows.append([name, f'{table}({columns})', purpose.get(name, '')])
    return rows


def report_blocks():
    evidence = json.loads((ROOT / 'evidence/verification.json').read_text(encoding='utf-8'))
    counts = test_category_counts()
    if evidence['status'] != 'passed' or sum(counts.values()) != evidence['unittest_count']:
        raise RuntimeError('已保存的验证结果与当前测试清单不一致')

    blocks = []

    def add(kind, value):
        blocks.append((kind, value))

    def para(text):
        add('para', text)

    def section(text):
        add('h1', text)

    def subsection(text):
        add('h2', text)

    def table(caption, columns, rows):
        add('table_caption', caption)
        add('table', (columns, rows))

    test_total = evidence['unittest_count']
    row_total = evidence['total_sample_tuples']
    results = {name: item['rows'] for name, item in evidence['reports'].items()}

    add('title', '科研实验室管理系统\n第三次小组作业报告')
    add('subtitle', 'Research Lab Manager · Course Project Deliverable 3')
    para(GROUP_LABEL)
    add('front_heading', '摘要')
    para('我们用 PostgreSQL 保存实验室的成员、项目、资助、论文和设备使用记录，表结构沿用第二阶段的设计。'
         '从终端菜单和网页都能修改成员、项目和设备使用记录。'
         '输入资助编号可以查到相应项目的参与成员，输入设备编号可以查到当前谁在用。'
         '报表还可以查项目经费排名和学生每年的发文数。')
    para('Abstract. We used PostgreSQL to store lab records in the tables designed in the previous phase. '
         'The terminal menu and web interface let users update members, projects, and equipment usage. '
         'Users can look up the members of a funded project, see who is using equipment, and view project funding and student publication reports.')
    add('pagebreak', '')

    section('1 实验任务')
    para('前两次作业根据项目说明[1]画出了 EER 图，确定了关系表。第三阶段用这些表建库，为每张表写入样例数据，再做一个能查询和修改数据的菜单程序[2]。拿 G001 这笔资助来说，导入样例时还得准备对应的项目 P001 和它的参与记录，演示时才能从资助编号查到 9 名成员。')
    subsection('1.1 本阶段的任务')
    para('课程要求把操作分成三组。项目与成员菜单用来录入、修改和删除成员及项目，也可以查项目状态、受资助项目的成员和同一项目内的指导关系。设备菜单维护设备和使用记录，查询装置状态、当前使用者及他们在做的项目。经费与成果菜单提供五项统计，包括项目资助排名、导师所指导成员的论文数、学生按专业和年份的发文数、指定日期前结束的项目及资助笔数，以及学生发文最多的三个年份。')
    para('报告还要交代建库步骤、程序的写法，以及第二阶段的表结构在实现中做了哪些调整。期末按课程安排预约时间，现场运行程序并用样例数据演示。')

    section('2 数据库实现')
    subsection('2.1 对第二阶段模式的调整')
    para('建库时沿用了第二阶段的 13 张表、13 个主键和 14 个外键[3]。成员编号和学号按文本保存，开头的零会保留。不同设备可以有相同的装置编号，所以使用记录要同时保存设备和装置编号，才能找到对应的装置。')
    para('资助金额按题意以美元录入，预算列仍用定点数，金额可以按分精确相加。这一阶段增加了项目结束日期、装置使用人数等约束，以及随使用记录更新装置状态的触发器。数据库还增加了六个查询索引和四个只读视图。报表直接查询相关的表。')
    para('教师、学生和外部合作者共用一张成员表，院系、学籍和合作单位分别存入对应的资料表。项目参与表记录每个成员在哪些项目中工作，作者表记录每篇论文有哪些成员参与。指导关系用被指导者的编号作主键，每人保存一段指导记录，仍在指导时结束日期留空。')
    table('表 1　数据库完整性规则', ['规则', '程序和数据库如何处理'], [
        ('成员分类和参与项目', '实验室成员恰属于一个与类型相符的子类，至少有一条项目参与记录。延迟触发器在事务提交前检查。'),
        ('负责人参与', '负责人必须是教师。提交时检查负责人是否也登记在该项目的参与记录中。'),
        ('装置与作者', '每种设备至少有一台装置，每篇成果至少有一位作者。删掉装置或作者后检查剩余记录。'),
        ('指导关系', 'mentee_id 主键限制每人至多一段指导。行内约束禁止自我指导，跨表检查禁止学生指导教师。'),
        ('使用时间及人数', '起止时间使用北京时间，区间左闭右开。录入时拒绝未来时间。同一装置同时最多三人，同一成员在同一装置上的非空区间不能重叠。'),
        ('装置状态', '未结束使用存在时装置为 in_use，全部结束后恢复 available。退役装置只能保留历史使用。'),
        ('项目结束日期', '已完成项目必须填写结束日期，进行中及暂停项目的实际结束日期留空。重新开启项目时同时清除该日期。'),
        ('其他约束', '第二阶段的学号唯一、日期先后、工时范围、预算非负等检查继续使用。TRUNCATE 由专门的触发器拒绝。'),
    ])
    subsection('2.2 建库和样例数据')
    para('首次启动时，程序先建表，再加约束和索引，然后插入样例数据并创建视图。整个过程在一个事务中完成，提交前检查延迟约束。任何一步失败都撤销本次建库。以后启动时会检查已有库的表、字段和约束函数，可以继续使用原来的记录。')
    para(f'样例用 INSERT 语句写入 13 张表，共 {row_total} 条记录。各表的行数列在表 2 中。')
    table('表 2　样例数据分布', ['表名', '记录数', '表名', '记录数'], [
        (left, evidence['table_counts'][left], right, evidence['table_counts'][right])
        for left, right in [
            ('lab_member', 'equipment'), ('faculty', 'device'), ('student', 'equipment_usage'),
            ('external_collaborator', 'publication'), ('research_project', 'authorship'),
            ('project_participation', 'mentorship'),
        ]
    ] + [('research_grant', evidence['table_counts']['research_grant'], '合计', row_total)])
    para('样例中 P001 有三笔资助，P009 一笔也没有。P004 恰好在 2025-01-01 结束，便于检查报表会不会把截止当天算进去。论文作者中有同专业和跨专业合著的学生。S003 和 S008 的指导已经结束，仍保留了记录。')
    para('设备中有退役装置，使用记录也有已结束和仍在使用两种。导入样例时，未结束的记录从导入时刻向前计算开始时间，方便建库后直接查到当前使用者。')

    section('3 程序实现与操作')
    table('表 3　程序各部分的分工', ['部分', '职责'], [
        ('数据库连接', '连接 PostgreSQL。第一次启动时准备样例库。'),
        ('终端菜单', '读取选项和输入，按终端宽度排表，结果较长时分页。'),
        ('数据维护', '新增、修改或删除成员、项目、设备等记录。一次操作涉及多张表时一起提交。'),
        ('报表查询', '把资助编号、设备编号或日期作为参数传给 SQL，返回查询结果。'),
        ('网页', '把表单输入交给同一套查询和写入函数，再显示结果。'),
    ])
    subsection('3.1 启动与演示')
    para('程序可以用 Docker Compose 启动，也可以连接本机的 PostgreSQL。用本机环境时，先启动数据库，再设置连接地址和账号。Windows 下从 Git Bash 启动。进入终端后可以从主菜单选择操作。使用网页时，浏览器打开程序显示的本机地址。')
    para('演示时可以先用 G001 查项目成员，再用 E001 查装置状态和使用者，最后运行经费和论文统计。运行 sh start.sh demo 可用预设样例参数一次输出十项查询，无需分页按键。')
    subsection('3.2 三组菜单和写入操作')
    table('表 4　终端菜单', ['主菜单', '数据维护', '查询或统计'], [
        ('1 项目与成员', '成员、项目、项目参与、各类成员资料和指导记录', '项目状态、按资助查成员、同项目指导关系'),
        ('2 设备使用', '设备、使用记录和具体装置', '装置状态、当前使用者和进行中的项目'),
        ('3 经费与成果', '资助、成果和作者', '资助总额前五、导师成果、专业与年份、截止日期、学生发文年份'),
    ])
    para('新增学生时，要在同一次操作中填成员资料、学生资料和至少一个参与项目。选择不存在的项目时，前面写入的成员和学生行也会回滚。新增项目会给负责人补一条参与记录。新增设备要同时登记首台装置，新增成果要同时指定作者。')
    para('终端修改时留空会保留原值，可用 NULL 清除可选字段。网页只提交改动的字段，也可以勾选清除。更换负责人时会更新参与角色，保留原负责人的参与记录和工时。删除须输入 DELETE 确认。试删仍负责项目的 F001 时，操作被拒绝，记录仍在。')
    para('在终端选择“设备使用跟踪”，再选“当前使用者及其项目”，输入 E001 就能看到设备的使用者。图 1 取自这次菜单操作的终端输出。')
    add('image', ('evidence/menu_snapshot.png', '图 1　终端主菜单与设备查询结果'))
    subsection('3.3 网页操作')
    para('网页和终端连接同一个 PostgreSQL 实例。图 2 至图 4 是导入样例数据后截取的网页界面。首页列出了进行中的项目和各设备的装置占用情况。')
    add('image', ('evidence/web_snapshot.png', '图 2　网页工作概览'))
    para('在“项目与成员”中打开“按资助查项目成员”，选择 G001。查询结果显示，它资助的 P001 项目有 9 名参与成员。')
    add('image', ('evidence/web_grant_members.png', '图 3　按 G001 查询项目成员'))
    para('在“设备使用”中打开“当前使用者及其项目”，选择 E001。结果和终端一致，共有 4 名使用者。S001 参加两个进行中的项目，占两行。S004 正在使用第二台装置，但没有参加进行中的项目，项目编号显示为“—”。')
    add('image', ('evidence/web_equipment_users.png', '图 4　查询 E001 的当前使用者'))

    section('4 查询结果')
    subsection('4.1 项目、指导与设备查询')
    table('表 5　五项状态和关联查询', ['查询', '样例输入', '查询结果'], [
        ('项目状态', 'P005', '高通量功能材料研究，进行中，负责人周景文。'),
        ('按资助查参与成员', 'G001', f'对应项目 P001，返回 {len(results["grant_members"])} 名参与成员。'),
        ('同项目指导关系', '全部项目', f'返回 {len(results["shared_project_mentorship"])} 条指导关系与项目组合。'),
        ('设备状态', 'E001', '两台装置都在使用，分别有三人和一人占用。'),
        ('当前使用者及项目', 'E001', f'四名成员，按正在进行的项目展开为 {len(results["equipment_current_users"])} 行。'),
    ])
    para('项目状态与负责人一起查询。给定资助时，先按资助编号找到所属项目，再查项目参与记录。同项目指导查询要求导师和被指导者各有一条参与记录，且项目编号相同。两人共同参加多个项目时，按项目分别列出，已结束的指导关系也包括在内。')
    para('设备状态由各台装置的状态汇总。当前使用的区间须覆盖查询时刻。报表再左连接使用者参加的项目，只选 active 且截至查询当天已开始的项目，日期按北京时间计算。F001 和 S002 均参加 P007，S001 参加 P006 和 P007，因此有两行。S004 的项目列为空。')
    subsection('4.2 资助总额前五的项目')
    table('表 6　项目资助汇总', ['项目', '项目名称', '总资助（美元）'], [
        (row['project_id'], row['title'], row['total_funding_usd'])
        for row in results['top_funded_projects']
    ])
    para('此查询只连接项目与资助，避免再连接参与表而把一笔资助按人数重复相加。P001 的 G002 和 G003 恰好都是 150000.50 美元，两笔都要算进去，三笔合计 550001.50 美元。无资助项目的金额显示为 0。按金额从高到低排序，金额相同时按项目编号先后排列，取前五项。')
    subsection('4.3 被指导者发表论文最多的导师')
    table('表 7　导师统计结果', ['导师编号', '姓名', '论文数'], [
        (row['mentor_id'], row['mentor_name'], row['publication_count'])
        for row in results['mentor_publications']
    ])
    para('按导师查出其被指导者的作者记录，然后按论文编号去重。同一个导师的两名被指导者合著一篇论文时，该导师计一篇。题目未限定指导期间，因此统计保存的指导关系所涉及的被指导者论文。F001 与 F002 各有 16 篇，两位导师都显示。没有论文时，结果也会保留并列为 0 的导师。')
    subsection('4.4 按专业和年份统计学生论文')
    groups = results['student_publications_by_major_year']
    years = sorted({row['publication_year'] for row in groups})
    majors = sorted({row['major'] for row in groups})
    totals = {(row['major'], row['publication_year']): row['publication_count'] for row in groups}
    table('表 8　学生论文数', ['专业', *(str(year) for year in years)], [
        (major, *(totals.get((major, year), 0) for year in years)) for major in majors
    ])
    para(f'查询按专业和发表年份分组，每组按论文编号去重[4]。同专业学生合著只计一篇，跨专业合著在各相关专业分别计数。查询统一按 C 排序规则排列专业，再按年份升序，换一台数据库也能保留顺序。样例返回 {len(groups)} 个有论文的分组，表 8 用 0 补齐其余格子。')
    subsection('4.5 截止日期前结束的项目')
    table('表 9　2025 年 1 月 1 日前结束的项目', ['项目', '结束日期', '资助笔数'], [
        (row['project_id'], row['end_date'], row['grant_count'])
        for row in results['ended_projects']
    ])
    para('只选已完成项目，且结束日期严格小于输入日期。P004 恰在 2025-01-01 结束，因此不在表 9 中。使用左连接保留无资助项目，COUNT(grant_id) 对 P009 计为 0。')
    subsection('4.6 学生发文最多的三个年份')
    table('表 10　学生发文年份排名', ['年份', '论文数'], [
        (row['publication_year'], row['publication_count']) for row in results['top_student_years']
    ])
    para('在每一年内，对所有学生作者的论文编号去重。把各专业的数量相加会重复计算跨专业合著，因此直接从作者和学生的关系重新统计。排序先看论文数，数量相同时较近的年份排在前面。')

    section('5 测试与问题处理')
    subsection('5.1 测试结果')
    para(f'我们单独建了一套测试库，导入后有 13 张表、{row_total} 条记录。十项查询各跑了两次，一次从程序出报表，一次直接执行 SQL，然后把结果与样例预期逐行比对。比如查 2025 年 1 月 1 日前结束的项目时，P009 也在结果里，资助笔数为 0。')
    para('终端上用 DEMO_STU 演示了新增、改名和删除。删除前，终端显示了改过的姓名。之后又试着删 F001，终端提示他还负责项目，拒绝了这次删除。')
    para('在网页上也新建了一条学生记录，保存后改名，再删除。我们每次都回到成员列表核对，删除后成员数恢复为 24。')
    table('表 11　终端演示记录', ['操作', '输入或对象', '观察结果'], [
        ('新增学生', 'DEMO_STU，加入 P007', '终端提示新增已提交。'),
        ('修改姓名', 'DEMO_STU', '删除前预览显示“终端修改姓名”。'),
        ('删除学生', 'DEMO_STU，输入 DELETE', '终端提示删除已提交。'),
        ('删除项目负责人', 'F001，输入 DELETE', '提示该成员仍负责项目，原记录保留。'),
    ])
    para(f'在 Windows 的独立 PostgreSQL 18.7 实例中复跑了 {test_total} 项自动化测试，结果全部通过。用例按测试内容分在表 12 中。')
    verification_rows = {
        'test_application': '数据增删改查、项目日期、装置状态及关联约束',
        'test_cli': '菜单输入、终端演示及操作失败后返回菜单',
        'test_concurrency': '两个连接同时登记同一装置的最后一个名额',
        'test_display': '中文列宽、折行及分页',
        'test_reports': '十项查询、零资助、并列结果及表结构',
        'test_web': '网页查询、写入失败后的回滚及连接关闭',
    }
    table('表 12　自动化测试分布', ['类别', '用例数', '覆盖内容'], [
        (label, counts[module], verification_rows[module]) for module, label, _ in TEST_CATEGORY_LABELS
    ])
    subsection('5.2 实现中遇到的问题')
    para('复查日期报表时发现，进行中的项目只要填了过去的结束日期，就会混进已结束项目的结果。后来在查询中加了“已完成”条件，数据库也只允许已完成项目填写实际结束日期。项目重新开放时，状态和原结束日期要一起修改。')
    para('核对装置的三人上限时，我们用两个数据库连接同时写入同一台装置的使用记录，当时已经有两人在用。写入前先加事务锁，后一次写入要等前一次提交，再重新统计人数。测试中第三人的记录提交后，第四人的记录被拒绝。')
    para('第一次在 Windows Git Bash 下启动时，虚拟环境已经建好，脚本却找不到 Python。原先只按 Linux 的目录结构找解释器，Windows 把解释器放在另一个位置。改为根据系统查找之后，我们分别在 Windows 和 WSL2 上重新启动了程序。')
    subsection('5.3 小结')
    para('设备使用记录 U028 登记了 S001 正在用 E001 的 1 号装置。设备报表再从参与表查到他正在参加 P006 和 P007，于是一次使用列了两行。以后如果要查这次使用是为了哪个项目，得在登记时一并记录项目编号。')

    section('参考文献')
    references = [
        'The Research Lab Manager. 数据库课程项目说明.',
        'Course Project, Deliverable 3 Requirements. 数据库课程作业要求.',
        '本组. 科研实验室管理系统逻辑结构设计报告. 第二阶段作业.',
        'SQL, Complex Queries, Aggregate Functions and Grouping, Advanced Querying Issues. 数据库课程讲义.',
        'Relational Algebra. Chapter 6, Part 1. 数据库课程讲义.',
        '本组. 科研实验室管理系统概念结构设计报告. 第一阶段作业.',
        'DB Design Theory, Functional Dependencies. 数据库课程讲义.',
        'DB Design Theory, Normal Forms. 数据库课程讲义.',
    ]
    for number, reference in enumerate(references, 1):
        add('reference', f'[{number}] {reference}')

    section('附录 A　查询 SQL')
    para('程序在执行查询时将输入值绑定到 %s 处。以下列出十条查询。')
    for index, (name, report) in enumerate(REPORTS.items(), 1):
        subsection(f'A.{index} {report["title"]}')
        params = ', '.join(report['params'])
        para(f'{name}  参数 {params}' if params else name)
        add('code', textwrap.dedent(report['sql']).strip() + ';')

    section('附录 B　关系代数')
    para('下式用 JOIN 和 LEFT OUTER JOIN 表示连接。σ 是选择，π 是投影[5]，γ 是分组聚集。')
    subsection('B.1 项目状态')
    para('先按负责人编号连接项目与成员，再按项目编号选择一行，最后投影项目状态和负责人姓名等显示字段。')
    para('π<project_id, title, status, start_date, end_date, planned_duration_days, leader_id, full_name>( σ<project_id = :project_id>( research_project JOIN<leader_id = member_id> lab_member ) )')
    subsection('B.2 项目资助总额')
    para('γ<project_id, title, SUM(budget) → total_funding_usd>( research_project LEFT OUTER JOIN<project_id> research_grant )')
    para('左连接保留无资助项目。SQL 将空的合计转为 0，再按合计降序、项目编号升序取前五。')
    subsection('B.3 按专业和年份统计学生论文')
    para('γ<major, publication_year, COUNT_DISTINCT(publication_id) → publication_count>( student JOIN<member_id> authorship JOIN<publication_id> publication )')
    para('在每个专业和年份的分组内按论文编号去重。相同论文涉及多个专业时各专业都保留该篇论文。')

    add('pagebreak', '')
    section('附录 C　概念结构图')
    para('两张图分别采用传统基数和最小最大值记法，均来自本组第一阶段报告[6]。')
    add('image', ('evidence/eer_traditional.png', '图 C.1　传统基数表示法'))
    add('image', ('evidence/eer_minmax.png', '图 C.2　最小最大值表示法'))

    add('pagebreak', '')
    section('附录 D　关系模式与索引')
    subsection('D.1 函数依赖与范式')
    para('按课程中函数依赖与范式的定义[7][8]检查，在第二阶段声明的业务规则下，各表已识别的非平凡函数依赖均由候选键决定，因此这些表满足 BCNF。学生表的 member_id 与 student_number 都是候选键。project_participation 的角色和工时依赖完整的成员与项目组合键，authorship 只有组合键，没有其他属性。')
    table('表 D.1　各表的候选键和主要函数依赖', ['关系表', '决定因素', '由键确定的属性'], [
        ('lab_member', 'member_id', '姓名、成员类型和加入日期。'),
        ('faculty', 'member_id', '所属院系。'),
        ('student', 'member_id，或 student_number', '学号、学业阶段、专业等学生资料。两个候选键均可确定全行。'),
        ('external_collaborator', 'member_id', '合作单位和简历。'),
        ('research_project', 'project_id', '项目标题、起止日期、计划天数、状态和负责人。'),
        ('project_participation', '(member_id, project_id)', '该成员在该项目中的角色和每周工时。单用其中一列无法确定。'),
        ('research_grant', 'grant_id', '资助机构、预算、开始日期、计划期限、报告要求和所属项目。'),
        ('equipment', 'equipment_id', '设备的名称、类别和手册位置。'),
        ('device', '(equipment_id, device_number)', '具体装置的购置日期和状态。'),
        ('equipment_usage', 'usage_id', '使用者、具体装置、起止时刻和用途。'),
        ('publication', 'publication_id', '论文题名、发表日期、刊载场所及 DOI。'),
        ('authorship', '(member_id, publication_id)', '关系只有这两列，没有依赖于键的其他属性。'),
        ('mentorship', 'mentee_id', '导师和指导起止日期。若以后保留多段指导记录，需要重新确定键。'),
    ])
    subsection('D.2 外键')
    para('14 个外键均采用 NO ACTION。装置引用由两列联合构成。')
    table('表 D.2　外键约束', ['来源表和列', '外键名称', '引用表和列'], [
        (f'{table_name}({columns})', name, f'{ref_table}({ref_columns})')
        for table_name, name, columns, ref_table, ref_columns, _ in foreign_key_rows()
    ])
    subsection('D.3 数据字典')
    para('PK、UQ 和 FK 分别表示主键、唯一约束和外键。')
    table('表 D.3　字段定义', ['表', '字段', '类型', '可空', '键'], schema_columns())
    subsection('D.4 索引')
    para('增加的索引主要支持外键连接、按项目汇总资助以及按装置检查使用时间。')
    table('表 D.4　查询索引', ['索引', '表和列', '主要用途'], index_rows())
    return blocks


def fonts():
    path=os.environ.get('LAB_REPORT_FONT')
    if path:
        return (path,0),(os.environ.get('LAB_REPORT_FONT_BOLD',path),0)
    path='/System/Library/Fonts/Supplemental/Songti.ttc'
    if Path(path).exists():
        return (path,6),(path,1)
    raise RuntimeError('请设置 LAB_REPORT_FONT 指向支持中文的 TrueType 字体')


def snapshots():
    import unicodedata
    from PIL import Image,ImageDraw,ImageFont
    (font_path,index),_=fonts()
    font=ImageFont.truetype(font_path,24,index=index)
    cell_w=13

    def char_columns(ch):
        return 2 if unicodedata.east_asian_width(ch) in 'WF' else 1

    def draw_mono_line(painter, x0, y, text, fill):
        x=x0
        for ch in text:
            painter.text((x, y), ch, font=font, fill=fill)
            x += char_columns(ch) * cell_w

    def draw(filename, lines):
        width = max(sum(char_columns(ch) for ch in line) for line in lines) * cell_w + 48
        canvas=Image.new('RGB',(width,48+32*len(lines)), '#14212b')
        painter=ImageDraw.Draw(canvas)
        for i,line in enumerate(lines):
            draw_mono_line(painter, 24, 22+32*i, line.rstrip(), '#e8eef1')
        canvas.save(ROOT/'evidence'/filename)

    menu=(ROOT/'evidence/menu_demo.txt').read_text(encoding='utf-8').splitlines()
    main_start = next(i for i, line in enumerate(menu) if '科研实验室管理系统' in line)
    report_start = menu.index(f'【{REPORTS["equipment_current_users"]["title"]}】')
    report_end = next(i for i in range(report_start, len(menu)) if menu[i].startswith('共 '))
    draw('menu_snapshot.png', menu[main_start:main_start+5] + [''] + menu[report_start:report_end+1])
    text=(ROOT/'evidence/demo_reports.txt').read_text(encoding='utf-8')
    start=text.index('=== top_funded_projects')
    end=text.index('=== student_publications_by_major_year',start)
    draw('report_snapshot.png',text[start:end].strip().splitlines())


def column_weights(headers):
    return {
        ('表名', '记录数', '表名', '记录数'): (0.35, 0.15, 0.35, 0.15),
        ('部分', '职责'): (0.28, 0.72),
        ('主菜单', '数据维护', '查询或统计'): (0.23, 0.37, 0.40),
        ('关系表', '决定因素', '由键确定的属性'): (0.25, 0.31, 0.44),
        ('规则', '程序和数据库如何处理'): (0.29, 0.71),
        ('范围', '表及行数'): (0.25, 0.75),
        ('查询', '样例输入', '查询结果'): (0.26, 0.17, 0.57),
        ('项目', '项目名称', '总资助（美元）'): (0.19, 0.53, 0.28),
        ('查询', '结果及说明'): (0.32, 0.68),
        ('类别', '用例数', '覆盖内容'): (0.29, 0.13, 0.58),
        ('范围', '表及决定因素'): (0.24, 0.76),
        ('来源表和列', '外键名称', '引用表和列'): (0.33, 0.34, 0.33),
        ('表', '字段', '类型', '可空', '键'): (0.26, 0.25, 0.30, 0.09, 0.10),
        ('索引', '表和列', '主要用途'): (0.33, 0.38, 0.29),
    }.get(tuple(headers), (1 / len(headers),) * len(headers))


def markdown(blocks, path):
    lines = []
    for kind, value in blocks:
        if kind in ('title', 'h1', 'h2', 'front_heading'):
            prefix = {'title': '# ', 'h1': '## ', 'h2': '### ', 'front_heading': '## '}[kind]
            lines.append(prefix + value.replace('\n', ' · '))
        elif kind == 'code':
            language = 'sql' if value.lstrip().startswith(('SELECT', 'WITH')) else 'text'
            lines.append(f'\x60\x60\x60{language}\n{value}\n\x60\x60\x60')
        elif kind == 'table':
            headers, rows = value
            lines.append('| ' + ' | '.join(headers) + ' |')
            lines.append('| ' + ' | '.join(['---'] * len(headers)) + ' |')
            for row in rows:
                cells = [str(cell).replace('|', r'\|').replace('\n', '<br>') for cell in row]
                lines.append('| ' + ' | '.join(cells) + ' |')
        elif kind == 'image':
            lines.append(f'![{value[1]}]({value[0]})')
        elif kind != 'pagebreak':
            lines.append(value)
        lines.append('')
    path.write_text('\n'.join(lines), encoding='utf-8', newline='\n')


def docx_report(blocks, path):
    from docx import Document
    from docx.shared import Cm, Emu, Pt
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn

    doc = Document()
    section = doc.sections[0]
    section.top_margin = section.bottom_margin = Cm(1.8)
    section.left_margin = section.right_margin = Cm(1.8)
    width = section.page_width - section.left_margin - section.right_margin
    normal = doc.styles['Normal']
    normal.font.name = 'Times New Roman'
    normal.font.size = Pt(10.5)
    normal.element.rPr.rFonts.set(qn('w:eastAsia'), '宋体')
    normal.paragraph_format.space_after = Pt(6)
    normal.paragraph_format.line_spacing = 1.18

    for index, (kind, value) in enumerate(blocks):
        if kind == 'pagebreak':
            doc.add_page_break()
        elif kind == 'title':
            doc.add_heading(value, 0)
        elif kind == 'subtitle':
            doc.add_paragraph(value, style='Subtitle')
        elif kind in ('h1', 'h2'):
            doc.add_heading(value, level=1 if kind == 'h1' else 2)
        elif kind == 'front_heading':
            doc.add_heading(value, level=2)
        elif kind == 'table_caption':
            p = doc.add_paragraph(value)
            p.paragraph_format.keep_with_next = True
            p.paragraph_format.space_after = Pt(4)
            p.runs[0].font.size = Pt(10)
            p.runs[0].bold = True
        elif kind == 'table':
            headers, rows = value
            weights = column_weights(headers)
            compact = headers == ['表', '字段', '类型', '可空', '键']
            short_table = len(rows) <= 8
            table = doc.add_table(rows=0, cols=len(headers))
            table.style = 'Table Grid'
            table.autofit = False
            for column, weight in zip(table.columns, weights):
                column.width = Emu(round(width * weight))
            for row_index, values in enumerate([headers, *rows]):
                row = table.add_row()
                properties = row._tr.get_or_add_trPr()
                properties.append(OxmlElement('w:cantSplit'))
                if row_index == 0:
                    properties.append(OxmlElement('w:tblHeader'))
                for cell, weight, content in zip(row.cells, weights, values):
                    cell.width = Emu(round(width * weight))
                    cell.text = str(content)
                    p = cell.paragraphs[0]
                    p.paragraph_format.keep_with_next = row_index == 0 or (short_table and row_index < len(rows))
                    if row_index != 0:
                        p.paragraph_format.space_after = Pt(1 if compact else 3)
                    for run in p.runs:
                        if row_index == 0:
                            run.bold = True
                        else:
                            run.font.size = Pt(8.5)
            doc.add_paragraph().paragraph_format.space_after = Pt(0)
        elif kind == 'code':
            p = doc.add_paragraph()
            fmt = p.paragraph_format
            fmt.keep_together = True
            fmt.line_spacing = 1
            run = p.add_run(value)
            run.font.name, run.font.size = 'Courier New', Pt(8)
            shade = OxmlElement('w:shd')
            shade.set(qn('w:fill'), 'F0F4F7')
            p._p.get_or_add_pPr().append(shade)
        elif kind == 'image':
            doc.add_picture(str(ROOT / value[0]), width=Cm(16.8))
            doc.paragraphs[-1].paragraph_format.keep_with_next = True
            doc.add_paragraph(value[1]).alignment = WD_ALIGN_PARAGRAPH.CENTER
        else:
            p = doc.add_paragraph(value)
            if index + 1 < len(blocks) and blocks[index + 1][0] in ('code', 'reference'):
                p.paragraph_format.keep_with_next = True

    footer = section.footer.paragraphs[0]
    footer.alignment = WD_ALIGN_PARAGRAPH.CENTER
    footer.add_run('Research Lab Manager D3 · ')
    page = OxmlElement('w:fldSimple')
    page.set(qn('w:instr'), 'PAGE')
    footer._p.append(page)
    doc.core_properties.title = '科研实验室管理系统第三次小组作业报告'
    doc.core_properties.author = GROUP_LABEL
    doc.core_properties.subject = 'Course Project Deliverable 3'
    doc.save(path)


def pdf_report(blocks, path):
    from PIL import Image as RasterImage
    from reportlab import rl_config
    from reportlab.lib import colors
    from reportlab.lib.enums import TA_CENTER
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.platypus import Image, KeepTogether, PageBreak, Paragraph, Preformatted
    from reportlab.platypus import SimpleDocTemplate, Spacer, Table, TableStyle

    rl_config.useA85 = 0
    regular, bold = fonts()
    pdfmetrics.registerFont(TTFont('LabCN', regular[0], subfontIndex=regular[1]))
    pdfmetrics.registerFont(TTFont('LabCNBold', bold[0], subfontIndex=bold[1]))
    body = ParagraphStyle('Body', fontName='LabCN', fontSize=10, leading=15.5, spaceAfter=7, wordWrap='CJK')
    heading_color = colors.HexColor('#163b50')
    title = ParagraphStyle('Title', parent=body, fontName='LabCNBold', fontSize=23, leading=31,
                           textColor=heading_color, spaceAfter=14)
    h1 = ParagraphStyle('Section', parent=body, fontName='LabCNBold', fontSize=14, leading=21,
                        spaceBefore=12, spaceAfter=8, keepWithNext=True, textColor=heading_color)
    h2 = ParagraphStyle('Subsection', parent=h1, fontSize=11.5, leading=17, spaceBefore=9)
    reference = ParagraphStyle('Reference', parent=body, keepWithNext=True)
    cell = ParagraphStyle('Cell', parent=body, fontSize=8, leading=12, spaceAfter=0)
    cell_header = ParagraphStyle('CellHeader', parent=cell, fontName='LabCNBold')
    table_caption = ParagraphStyle('TableCaption', parent=cell_header, fontSize=10,
                                   spaceBefore=5, spaceAfter=4, keepWithNext=True)
    caption = ParagraphStyle('FigureCaption', parent=cell, alignment=TA_CENTER, spaceAfter=8)
    code = ParagraphStyle('Code', fontName='Courier', fontSize=8, leading=10.4,
                          backColor=colors.HexColor('#f0f4f7'), borderPadding=6, spaceAfter=9)
    available = A4[0] - 100
    story = []
    consumed = set()
    for index, (kind, value) in enumerate(blocks):
        if index in consumed:
            continue
        if kind == 'h2' and [item[0] for item in blocks[index + 1:index + 3]] == ['para', 'code']:
            story.append(KeepTogether([
                Paragraph(escape(value), h2),
                Paragraph(escape(blocks[index + 1][1]), body),
                Preformatted(blocks[index + 2][1], code),
            ]))
            consumed.update((index + 1, index + 2))
            continue
        if kind == 'pagebreak':
            story.append(PageBreak())
        elif kind == 'table':
            headers, rows = value
            padding = 3 if len(rows) >= 12 else 5
            data = [[Paragraph(escape(str(content)).replace('\n', '<br/>'), cell_header)
                     for content in headers]]
            data.extend([Paragraph(escape(str(content)).replace('\n', '<br/>'), cell)
                         for content in row] for row in rows)
            table = Table(data, colWidths=[available * weight for weight in column_weights(headers)],
                          repeatRows=1, hAlign='LEFT')
            table.setStyle(TableStyle([
                ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#e4eff5')),
                ('GRID', (0, 0), (-1, -1), .35, colors.HexColor('#aabfc8')),
                ('VALIGN', (0, 0), (-1, -1), 'TOP'),
                ('LEFTPADDING', (0, 0), (-1, -1), 5),
                ('RIGHTPADDING', (0, 0), (-1, -1), 5),
                ('TOPPADDING', (0, 0), (-1, -1), padding),
                ('BOTTOMPADDING', (0, 0), (-1, -1), padding),
            ]))
            story += [table, Spacer(1, 9)]
        elif kind == 'image':
            image, label = value
            with RasterImage.open(ROOT / image) as raster:
                width, height = raster.size
            factor = min(available / width, 420 / height)
            story.append(KeepTogether([
                Image(str(ROOT / image), width=width * factor, height=height * factor),
                Spacer(1, 4),
                Paragraph(escape(label), caption),
            ]))
        elif kind == 'code':
            story.append(Preformatted(value, code))
        else:
            sty = {'title': title, 'h1': h1, 'h2': h2, 'front_heading': h2,
                   'table_caption': table_caption}.get(kind, body)
            if kind == 'reference' and index + 1 < len(blocks) and blocks[index + 1][0] == 'reference':
                sty = reference
            story.append(Paragraph(escape(value).replace('\n', '<br/>'), sty))

    def footer(canvas, document):
        canvas.saveState()
        canvas.setFont('Helvetica', 8)
        canvas.setFillColor(colors.grey)
        canvas.drawString(44, 23, 'Research Lab Manager - Deliverable 3')
        canvas.drawRightString(A4[0] - 44, 23, str(document.page))
        canvas.restoreState()

    report = SimpleDocTemplate(str(path), pagesize=A4, leftMargin=44, rightMargin=44,
                               topMargin=39, bottomMargin=42, title='科研实验室管理系统第三次小组作业报告',
                               author=GROUP_LABEL)
    report.build(story, onFirstPage=footer, onLaterPages=footer)


def main():
    snapshots()
    blocks=report_blocks()
    base=ROOT/'第三次小组作业报告'
    markdown(blocks,base.with_suffix('.md'))
    docx_report(blocks,base.with_suffix('.docx'))
    pdf_report(blocks,base.with_suffix('.pdf'))
    print('已生成统一内容源的 Markdown、DOCX、嵌字 PDF 及真实日志图。')


if __name__=='__main__':main()

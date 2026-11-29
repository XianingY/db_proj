"""Validate generated report containers, content, embedded Chinese fonts and bounds."""
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path
import xml.etree.ElementTree as ET

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT))
from docx import Document
from pypdf import PdfReader
from PIL import Image
from research_lab.reports import REPORTS
from docs.build_report import GROUP_LABEL, TEST_CATEGORY_LABELS, foreign_key_rows, report_blocks, test_category_counts


def main():
    pdf=ROOT/'第三次小组作业报告.pdf'
    reader=PdfReader(pdf)
    text='\n'.join(p.extract_text() or '' for p in reader.pages)
    compact=re.sub(r'\s+','',text)
    markdown=(ROOT/'第三次小组作业报告.md').read_text(encoding='utf-8')
    doc=Document(ROOT/'第三次小组作业报告.docx')
    doc_text='\n'.join(p.text for p in doc.paragraphs)+'\n'+'\n'.join(
        cell.text for t in doc.tables for row in t.rows for cell in row.cells)
    # Test/tuple counts come from the freshly generated evidence, never hardcoded,
    # so the documents cannot drift away from the real run they describe.
    v=json.loads((ROOT/'evidence/verification.json').read_text(encoding='utf-8'))
    blocks = report_blocks()
    expected_tables = sum(kind == 'table' for kind, _ in blocks)
    figures = [value for kind, value in blocks if kind == 'image']
    assert reader.metadata.author == doc.core_properties.author == GROUP_LABEL
    required = [
        GROUP_LABEL, '摘要', '实验任务', '数据库实现', '程序实现与操作', '查询结果', '测试与问题处理', '参考文献',
        f'{v["unittest_count"]}项自动化测试', f'{v["total_sample_tuples"]}条记录', '1000000.75',
        'TRUNCATE', 'Git Bash', '外键约束', '函数依赖', 'BCNF', '关系代数', 'γ', '数据字典', 'EER',
        *REPORTS, *[caption for _, caption in figures],
    ]
    contents = [('PDF', compact), ('DOCX', re.sub(r'\s+', '', doc_text)),
                ('MD', re.sub(r'\s+', '', markdown))]
    for item in required:
        for label, content in contents:
            assert re.sub(r'\s+', '', item) in content, (label, item)
    assert '\ufffd' not in text,'PDF text contains replacement character'
    # Songti has no glyph for U+22C8 / U+27D5 / U+2131; reportlab emits NUL for
    # those codepoints. Fail loudly instead of shipping a PDF with missing symbols.
    assert '\x00' not in text,'PDF text contains a missing glyph (NUL from the embedded font)'
    assert len(doc.inline_shapes) == len(figures)
    assert len(doc.tables) == expected_tables
    # 防回归：文档里不允许再出现与真实运行不符的旧测试数字或旧分类规模。
    # 只禁止真正的旧口径：51 项时代的总数，以及已改名/改数的旧分类行。
    # 注意“25 项数据库业务测试”如今仍是正确分类，不能列入禁用词。
    stale_markers = ['51 项测试', '；51 项', '7 项真实终端测试',
                     '18 项报表与结构测试']
    for marker in stale_markers:
        assert marker not in markdown and marker not in doc_text, marker

    demo_script = (ROOT / 'docs' / 'demo_script.md').read_text(encoding='utf-8')
    assert f"{v['unittest_count']} 个自动化测试" in demo_script, 'demo_script.md 测试数未同步'
    assert '80 个自动化测试' not in demo_script, 'demo_script.md 含过期测试数'
    pkg_readme = (ROOT / 'README.md').read_text(encoding='utf-8')
    assert '18.6' not in pkg_readme, 'ProjDel3/README.md 含过期 PostgreSQL 小版本号 18.6'
    repo_readme_path = ROOT.parent.parent.parent / 'README.md'
    if repo_readme_path.exists():
        repo_readme = repo_readme_path.read_text(encoding='utf-8')
        assert f"{v['unittest_count']} 项自动化测试" in repo_readme, '根目录 README.md 测试数未同步'
        assert '18.6' not in repo_readme, '根目录 README.md 含过期 PostgreSQL 小版本号 18.6'
    category_counts = test_category_counts()
    assert sum(category_counts.values()) == v['unittest_count']
    for module, label, _coverage in TEST_CATEGORY_LABELS:
        row_prefix = f'| {label} | {category_counts[module]} |'
        assert row_prefix in markdown, row_prefix
    fk_names = [row[1] for row in foreign_key_rows()]
    assert len(fk_names) == 14
    compact_md = re.sub(r'\s+', '', markdown)
    for name in fk_names:
        assert name in compact_md, name
    embedded=[]
    for page in reader.pages:
        fonts=page['/Resources'].get('/Font',{})
        for reference in fonts.values():
            font=reference.get_object()
            descriptor=font.get('/FontDescriptor')
            if descriptor and descriptor.get_object().get('/FontFile2'):
                embedded.append(str(font['/BaseFont']))
    assert embedded,'No embedded TrueType font found'
    for filename, _ in figures:
        with Image.open(ROOT / filename) as image:
            image.verify()
    bounds=None
    if shutil.which('pdftotext'):
        result=subprocess.run(['pdftotext','-enc','UTF-8','-bbox-layout',str(pdf),'-'],encoding='utf-8',capture_output=True,check=True)
        root=ET.fromstring(result.stdout)
        ns={'x':'http://www.w3.org/1999/xhtml'}
        words=0
        for page in root.findall('.//x:page',ns):
            w,h=float(page.attrib['width']),float(page.attrib['height'])
            for word in page.findall('.//x:word',ns):
                words+=1
                a=word.attrib
                assert 0<=float(a['xMin'])<=float(a['xMax'])<=w+.5,('horizontal overflow',word.text,a)
                assert 0<=float(a['yMin'])<=float(a['yMax'])<=h+.5,('vertical overflow',word.text,a)
        bounds={'word_count':words,'all_words_inside_page':True}
    validation={'status':'passed','pdf_pages':len(reader.pages),'pdf_bytes':pdf.stat().st_size,
        'docx_tables':len(doc.tables),
        'docx_tables_expected':expected_tables,
        'unittest_count_in_documents':v['unittest_count'],'docx_images':len(doc.inline_shapes),
        'all_ten_report_sql_keys_present':True,'required_content_present_in_all_formats':True,
        'embedded_truetype_fonts':sorted(set(embedded)),'text_bounds':bounds,
        'figure_images_verified':True}
    (ROOT/'evidence/document_validation.json').write_text(
        json.dumps(validation,ensure_ascii=False,indent=2)+'\n', encoding='utf-8', newline='\n')
    print('文档验证通过：',json.dumps(validation,ensure_ascii=False))


if __name__=='__main__':main()

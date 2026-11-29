'use strict';
/* Research Lab Manager D3 — classroom frontend.
   Vanilla JS, no framework, no CDN: everything comes from the local JSON API,
   which in turn reuses the same LabService / run_report as the terminal. */

const $ = (sel, root) => (root || document).querySelector(sel);
const el = (tag, attrs, ...kids) => {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'html') node.innerHTML = value;
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
    else if (value !== null && value !== undefined) node.setAttribute(key, value);
  }
  for (const kid of kids) {
    if (kid === null || kid === undefined) continue;
    node.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  }
  return node;
};

let META = null;
let overviewLoaded = false;

const STATUS_LABELS = {
  active: '进行中', completed: '已完成', paused: '已暂停',
  available: '可用', in_use: '使用中', retired: '已退役',
};
const MEMBER_LABELS = { faculty: '教师', student: '学生', collaborator: '外部合作者' };
const VIEW_LABELS = {
  overview: '工作概览', menu1: '项目与成员', menu2: '设备使用', menu3: '资助与成果',
  schema: '关系模式', integrity: '完整性检查', verify: '测试记录',
};

const EXTRA_LABELS = {
  title: '标题', full_name: '姓名', status: '状态', leader_name: '负责人姓名',
  total_funding_usd: '总资助 USD', mentor_id: '导师编号', mentor_name: '导师姓名',
  mentee_id: '被指导者编号', mentee_name: '被指导者姓名', publication_count: '成果数',
  grant_count: '资助数', device_count: '装置数', available_device_count: '可用数',
  in_use_device_count: '使用中数', retired_device_count: '退役数', devices: '装置明细',
  mentorship_start_date: '指导开始日', mentorship_end_date: '指导结束日',
  end_before: '截止日期',
  project_role: '角色', weekly_hours: '每周工时', member_type: '类型',
  project_id: '项目编号', member_id: '成员编号', grant_id: '资助编号',
  equipment_id: '设备编号', device_number: '装置编号', publication_id: '成果编号',
  usage_id: '使用编号', started_at: '开始时刻', ended_at: '结束时刻', purpose: '目的',
};
const labelOf = (key) => {
  for (const table of Object.keys(META.tables)) {
    const field = META.tables[table].fields[key];
    if (field) return field.label;
  }
  return EXTRA_LABELS[key] || key;
};

const MENUS = {
  1: {
    entities: ['lab_member', 'research_project', 'project_participation',
               'faculty', 'student', 'external_collaborator', 'mentorship'],
    reports: ['project_status', 'grant_members', 'shared_project_mentorship'],
  },
  2: {
    entities: ['equipment', 'equipment_usage', 'device'],
    reports: ['equipment_status', 'equipment_current_users'],
  },
  3: {
    entities: ['research_grant', 'publication', 'authorship'],
    reports: ['top_funded_projects', 'mentor_publications',
              'student_publications_by_major_year', 'ended_projects', 'top_student_years'],
  },
};

const REPORT_NOTES = {
  grant_members: '选择一笔资助，查看相应项目的参与成员。',
  shared_project_mentorship: '两人都参加同一项目才会列出，已结束的指导关系也包括在内。',
  equipment_current_users: '项目列显示使用者参加的进行中项目。一人参加多个项目时会分成多行。',
  top_funded_projects: '每笔资助都计入总额，同金额的两笔资助也分别计算。',
  mentor_publications: '同一导师的两名被指导者合著一篇，只计一篇。并列第一的导师都会列出。',
  student_publications_by_major_year: '同专业合著只计一篇，跨专业合著时各专业分别计入。',
  ended_projects: '列出在截止日期前完成的项目。无资助的项目也会列出，资助数为 0。',
  top_student_years: '每篇论文在发表年份只计一次。论文数相同，较近的年份排在前面。',
};

async function api(path, options) {
  const res = await fetch(path, options);
  let data = null;
  try { data = await res.json(); } catch (error) { data = null; }
  if (!res.ok || !data || data.ok !== true) {
    throw new Error((data && data.error) || ('HTTP ' + res.status));
  }
  return data;
}

function toast(message, isError) {
  const box = el('div', { class: isError ? 'err' : '', text: message });
  $('#toast').append(box);
  setTimeout(() => box.remove(), isError ? 6000 : 2600);
}

const pretty = (value) => {
  if (value === null || value === undefined) return 'NULL';
  if (Array.isArray(value) && value.every((item) => item && typeof item === 'object' && 'device_number' in item && 'status' in item)) {
    return value.length
      ? value.map((d) => `${d.device_number} (${STATUS_LABELS[d.status] || d.status}, ${d.purchase_date || ''})`).join(' · ')
      : '无';
  }
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
};

/* ---------------------------------------------------------------- tables */
const PAGE_SIZE = 25;

function dataTable(rows, withActions) {
  if (!rows.length) return [el('p', { class: 'empty', text: '无匹配记录。' })];
  const columns = Object.keys(rows[0]).filter((c) => c !== '__table');
  const state = { shown: PAGE_SIZE };
  const wrapper = el('div', { class: 'table-wrap' });
  const draw = () => {
    const slice = rows.slice(0, state.shown);
    const head = el('tr', null,
      ...columns.map((c) => el('th', { text: labelOf(c) })),
      withActions ? el('th', { text: '操作' }) : null);
    const body = slice.map((row) => el('tr', null,
      ...columns.map((c) => el('td', {
        class: /^[-\d.]+$/.test(pretty(row[c])) ? 'num' : '',
      }, c === 'status' && Object.hasOwn(STATUS_LABELS, row[c])
        ? el('span', { class: 'status-pill ' + row[c], text: STATUS_LABELS[row[c]] })
        : c === 'member_type' ? (MEMBER_LABELS[row[c]] || pretty(row[c]))
          : row[c] == null ? '—' : pretty(row[c]))),
      withActions ? el('td', { class: 'rowact' },
        row.__table === 'lab_member'
          ? el('button', { text: '详情', onclick: () => openMemberDetail(row.member_id) })
          : null,
        row.__table === 'research_project'
          ? el('button', { text: '换负责人', onclick: () => openReassignLeader(row) })
          : null,
        el('button', { text: '修改', onclick: () => openUpdate(row.__table, row) }),
        el('button', { text: '删除', onclick: () => openDelete(row.__table, row) })) : null));
    wrapper.replaceChildren(el('table', { class: 'data' },
      el('thead', null, head), el('tbody', null, ...body)));
    if (rows.length > state.shown) {
      wrapper.append(el('button', {
        class: 'btn btn--ghost', style: 'margin-top:10px',
        text: '加载更多（还有 ' + (rows.length - state.shown) + ' 行，共 ' + rows.length + ' 行）',
        onclick: () => { state.shown += PAGE_SIZE; draw(); },
      }));
    }
  };
  draw();
  return [wrapper];
}

async function idOptions(table) {
  const data = await api('/api/rows?table=' + table);
  const keys = META.tables[table].keys;
  const labelKey = ['full_name', 'title', 'equipment_name', 'grant_id']
    .find((k) => Object.keys(data.rows[0] || {}).includes(k)) || keys[0];
  return data.rows.map((row) => ({
    value: keys.map((k) => row[k]).join(' / '),
    text: keys.map((k) => row[k]).join(' / ') + '  ' + (row[labelKey] || ''),
  }));
}

async function attachDatalist(input, table) {
  const listId = 'dl-' + table + '-' + Math.random().toString(36).slice(2, 8);
  const list = el('datalist', { id: listId, class: 'modal-datalist' });
  input.setAttribute('list', listId);
  document.body.append(list);
  try {
    for (const option of await idOptions(table)) {
      list.append(el('option', { value: option.value, text: option.text }));
    }
  } catch (error) { /* 建议列表失败不阻塞录入 */ }
}

const ID_SOURCE = {
  project_id: 'research_project', member_id: 'lab_member', leader_id: 'faculty',
  equipment_id: 'equipment', publication_id: 'publication',
  mentor_id: 'lab_member', mentee_id: 'lab_member', grant_id: 'research_grant',
};

function shanghaiNowString() {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Shanghai',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
      hourCycle: 'h23',
    }).formatToParts(new Date()).map((p) => [p.type, p.value])
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

async function refreshMeta() {
  META = (await api('/api/meta')).meta;
  overviewLoaded = false;
  renderSchema();
  renderVerify();
}

/* ---------------------------------------------------------------- entity */
async function openEntity(table, keyword = '') {
  showView('menu' + PANEL_OF[table], true);
  setActive(PANEL_OF[table], table);
  const panel = $('#panel' + PANEL_OF[table]);
  panel.replaceChildren(el('p', { class: 'empty', text: '载入中…' }));
  const spec = META.tables[table];
  const search = el('input', { type: 'search', 'aria-label': '搜索' + spec.label, placeholder: '搜索' + spec.label, value: keyword });
  const addButton = el('button', { class: 'btn btn--accent', text: '新增' + spec.label, onclick: () => openCreate(table) });
  const refresh = el('button', { class: 'btn btn--ghost', text: '刷新' });
  const holder = el('div');
  const toolbar = el('div', { class: 'toolbar' }, search, refresh, addButton);
  panel.replaceChildren(
    el('div', { class: 'panel-head' }, el('h3', { text: spec.label })),
    toolbar, holder);

  async function load() {
    holder.replaceChildren(el('p', { class: 'empty', text: '载入中…' }));
    try {
      const data = await api('/api/rows?table=' + table + '&q=' + encodeURIComponent(search.value || ''));
      const rows = data.rows.map((row) => Object.assign({ __table: table }, row));
      holder.replaceChildren(...dataTable(rows, true),
        el('p', { class: 'countline', text: '共 ' + rows.length + ' 条记录' }));
    } catch (error) {
      holder.replaceChildren(el('p', { class: 'empty', text: '载入失败：' + error.message }));
    }
  }
  search.addEventListener('keydown', (event) => { if (event.key === 'Enter') load(); });
  refresh.addEventListener('click', load);
  await load();
}

/* ---------------------------------------------------------------- forms */
function fieldRow(table, key, value, forUpdate) {
  const spec = META.tables[table].fields[key];
  const kind = spec.kind;
  const nullable = kind.endsWith('?');
  const baseKind = nullable ? kind.slice(0, -1) : kind;
  let input;
  let extraAction = null;
  const choices = {
    member_type: ['faculty', 'student', 'collaborator'],
  };
  if (table === 'research_project' && key === 'status') choices.status = ['active', 'completed', 'paused'];
  if (table === 'device' && key === 'status') choices.status = ['available', 'in_use', 'retired'];
  if (choices[key]) {
    input = el('select', { class: 'fcontrol' },
      ...(forUpdate ? [el('option', { value: '', text: '（留空保留）' })] : []),
      ...choices[key].map((c) => el('option', { value: c, text: STATUS_LABELS[c] || MEMBER_LABELS[c] || c })));
    if (value) input.value = value;
  } else if (baseKind === 'date') {
    input = el('input', { class: 'fcontrol', type: 'date', value: value || '' });
  } else {
    input = el('input', { class: 'fcontrol', type: 'text', value: value === null || value === undefined ? '' : value });
    if (ID_SOURCE[key]) attachDatalist(input, ID_SOURCE[key]);
  }
  input.setAttribute('aria-label', spec.label);
  if (forUpdate) input.placeholder = value === null ? 'NULL（留空保留）' : pretty(value);

  let controlNode = input;
  let nowButton = null;
  if (baseKind === 'datetime') {
    nowButton = el('button', {
      type: 'button', class: 'btn btn--ghost btn--sm', text: '当前北京时间',
      onclick: () => { input.value = shanghaiNowString(); },
    });
    controlNode = el('div', { class: 'dt-row' }, input, nowButton);
  }

  let nullToggle = null;
  if (forUpdate && nullable) {
    const checkbox = el('input', { type: 'checkbox' });
    checkbox.addEventListener('change', () => {
      input.disabled = checkbox.checked;
      if (nowButton) nowButton.disabled = checkbox.checked;
    });
    nullToggle = el('label', { class: 'null-toggle' }, checkbox, '清除此项');
  }

  const row = el('div', { class: 'frow' },
    el('div', null,
      el('span', { class: 'flabel', text: spec.label }),
      spec.hint && !choices[key] ? el('span', { class: 'fhint', text: spec.hint }) : null),
    controlNode,
    nullToggle);
  if (forUpdate) row.dataset.originalValue = input.value.trim();
  return row;
}

const readValue = (row, changedOnly = false) => {
  const clearBox = row.querySelector('.null-toggle input');
  if (clearBox && clearBox.checked) return 'NULL';
  const value = row.querySelector('.fcontrol').value;
  return changedOnly && value.trim() === row.dataset.originalValue ? '' : value;
};

function readChanges(rows) {
  const values = rows.map(([key, row]) => [key, readValue(row, true)]);
  return Object.fromEntries(values.filter(([, value]) => value.trim() !== ''));
}

let lastFocus = null;

function modalShell(title, sub, bodyNodes, actions) {
  const modal = $('#modal');
  lastFocus = document.activeElement;
  modal.replaceChildren(
    el('h3', { id: 'modal-title', text: title }),
    sub ? el('div', { class: 'msub', text: sub }) : null,
    ...bodyNodes,
    el('div', { class: 'mactions' }, ...actions));
  $('#overlay').classList.add('open');
  const focusables = () => [...modal.querySelectorAll('button,input,select')]
    .filter((node) => !node.disabled);
  setTimeout(() => (focusables()[0] || modal).focus(), 0);
  modal.onkeydown = (event) => {
    if (event.key !== 'Tab') return;
    const items = focusables();
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault(); last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault(); first.focus();
    }
  };
}
const closeModal = () => {
  $('#overlay').classList.remove('open');
  for (const list of document.querySelectorAll('datalist.modal-datalist')) list.remove();
  if (lastFocus && document.contains(lastFocus)) lastFocus.focus();
};
$('#overlay').addEventListener('click', (event) => {
  if (event.target.id === 'overlay') closeModal();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeModal();
});

function openCreate(table) {
  const spec = META.tables[table];
  const groups = [];
  const collect = {};

  function group(title, tableOfFields, skip) {
    const rows = [];
    const grid = el('div', { class: 'fgrid' });
    for (const key of Object.keys(META.tables[tableOfFields].fields)) {
      if (skip && skip.includes(key)) continue;
      const row = fieldRow(tableOfFields, key, null, false);
      rows.push([key, row]);
      grid.append(row);
    }
    collect[tableOfFields] = rows;
    groups.push(el('div', { class: 'fgroup' }, el('h4', { text: title }), grid));
    return rows;
  }

  if (table === 'lab_member') {
    const memberRows = group('基本资料', 'lab_member');
    const subtypeHolder = el('div');
    let subtypeRows = null;
    const typeInput = memberRows.find(([k]) => k === 'member_type')[1].querySelector('select');
    const rebuild = () => {
      subtypeHolder.replaceChildren();
      const target = { faculty: 'faculty', student: 'student', collaborator: 'external_collaborator' }[typeInput.value];
      subtypeRows = target ? group(META.tables[target].label, target, ['member_id']) : null;
      subtypeHolder.append(...groups.slice(-1));
    };
    typeInput.addEventListener('change', rebuild);
    const participationHolder = el('div');
    const participationLists = [];
    const syncPartButtons = () => {
      for (const item of participationLists) {
        item.removeBtn.style.display = participationLists.length > 1 ? '' : 'none';
      }
    };
    const addParticipation = () => {
      const rows = [];
      const grid = el('div', { class: 'fgrid' });
      for (const key of ['project_id', 'project_role', 'weekly_hours']) {
        const row = fieldRow('project_participation', key, null, false);
        rows.push([key, row]);
        grid.append(row);
      }
      const item = { rows };
      const removeBtn = el('button', {
        type: 'button', class: 'btn btn--ghost btn--sm', text: '移除',
        onclick: () => {
          const idx = participationLists.indexOf(item);
          if (idx >= 0) participationLists.splice(idx, 1);
          block.remove();
          syncPartButtons();
        },
      });
      item.removeBtn = removeBtn;
      const block = el('div', { class: 'fsub' },
        el('div', { class: 'fsub-head' }, el('span', { text: '参与项目' }), removeBtn),
        grid);
      participationLists.push(item);
      participationHolder.append(block);
      syncPartButtons();
    };
    addParticipation();
    modalShell('新增成员', '填写成员资料，并选择至少一个已登记的项目。',
      [groups[0], subtypeHolder,
       el('div', { class: 'fgroup' }, el('h4', { text: '项目参与（至少一个）' }), participationHolder,
         el('button', { type: 'button', class: 'btn btn--ghost', style: 'margin-top:10px', text: '＋ 再加一个项目', onclick: addParticipation }))],
      [el('button', { class: 'btn btn--ghost', text: '取消', onclick: closeModal }),
       el('button', { class: 'btn btn--accent', text: '提交新增', onclick: async () => {
         try {
           const member = Object.fromEntries(memberRows.map(([k, r]) => [k, readValue(r)]));
           const target = { faculty: 'faculty', student: 'student', collaborator: 'external_collaborator' }[member.member_type];
           if (!target) throw new Error('请选择成员类型。');
           const subtype = Object.fromEntries((collect[target] || []).map(([k, r]) => [k, readValue(r)]));
           const participations = participationLists.map((item) => Object.fromEntries(item.rows.map(([k, r]) => [k, readValue(r)])));
           await api('/api/rows', { method: 'POST', headers: { 'Content-Type': 'application/json' },
             body: JSON.stringify({ table, member, subtype, participations }) });
           closeModal(); toast('新增已提交'); await refreshMeta(); openEntity(table);
         } catch (error) { toast(error.message, true); }
       } })]);
    rebuild();
    return;
  }

  if (table === 'research_project' || table === 'equipment') {
    const mainRows = group(spec.label, table);
    const childHolder = el('div');
    const childLists = [];
    const syncChildButtons = () => {
      const minCount = table === 'equipment' ? 1 : 0;
      for (const item of childLists) {
        item.removeBtn.style.display = childLists.length > minCount ? '' : 'none';
      }
    };
    const addChildRow = (childTableName, childKeys, rowLabel) => {
      const rows = [];
      const grid = el('div', { class: 'fgrid' });
      for (const key of childKeys) {
        const row = fieldRow(childTableName, key, null, false);
        rows.push([key, row]);
        grid.append(row);
      }
      const item = { rows };
      const removeBtn = el('button', {
        type: 'button', class: 'btn btn--ghost btn--sm', text: '移除',
        onclick: () => {
          const idx = childLists.indexOf(item);
          if (idx >= 0) childLists.splice(idx, 1);
          block.remove();
          syncChildButtons();
        },
      });
      item.removeBtn = removeBtn;
      const block = el('div', { class: 'fsub' },
        el('div', { class: 'fsub-head' }, el('span', { text: rowLabel }), removeBtn),
        grid);
      childLists.push(item);
      childHolder.append(block);
      syncChildButtons();
    };
    if (table === 'equipment') {
      addChildRow('device', ['device_number', 'purchase_date', 'status'], '装置条目');
    }
    const extra = table === 'research_project'
      ? el('div', { class: 'fgroup' },
          el('h4', { text: '参与成员' }),
          el('p', { class: 'sec-note', style: 'margin:0 0 10px', text: '负责人会自动加入项目，默认每周工时为 0。' }),
          childHolder,
          el('button', {
            type: 'button', class: 'btn btn--ghost', style: 'margin-top:10px', text: '＋ 添加参与成员',
            onclick: () => addChildRow('project_participation', ['member_id', 'project_role', 'weekly_hours'], '参与成员'),
          }))
      : el('div', { class: 'fgroup' },
          el('h4', { text: '具体装置（至少一台）' }),
          childHolder,
          el('button', {
            type: 'button', class: 'btn btn--ghost', style: 'margin-top:10px', text: '＋ 再加一台装置',
            onclick: () => addChildRow('device', ['device_number', 'purchase_date', 'status'], '装置条目'),
          }));
    modalShell('新增' + spec.label, '', [groups[0], extra],
      [el('button', { class: 'btn btn--ghost', text: '取消', onclick: closeModal }),
       el('button', { class: 'btn btn--accent', text: '提交新增', onclick: async () => {
         try {
           const main = Object.fromEntries(mainRows.map(([k, r]) => [k, readValue(r)]));
           if (table === 'equipment') {
             const devices = childLists.map((item) => Object.fromEntries(item.rows.map(([k, r]) => [k, readValue(r)])));
             await api('/api/rows', { method: 'POST', headers: { 'Content-Type': 'application/json' },
               body: JSON.stringify({ table, equipment: main, devices }) });
           } else {
             const participants = childLists.map((item) => Object.fromEntries(item.rows.map(([k, r]) => [k, readValue(r)])));
             await api('/api/rows', { method: 'POST', headers: { 'Content-Type': 'application/json' },
               body: JSON.stringify({ table, project: main, participants }) });
           }
           closeModal(); toast('新增已提交'); await refreshMeta(); openEntity(table);
         } catch (error) { toast(error.message, true); }
       } })]);
    return;
  }

  if (table === 'publication') {
    const mainRows = group('学术成果', table);
    const authors = el('input', { type: 'text', placeholder: '成员编号，逗号分隔，至少一个' });
    modalShell('新增成果', '',
      [groups[0], el('div', { class: 'fgroup' }, el('h4', { text: '作者' }), authors)],
      [el('button', { class: 'btn btn--ghost', text: '取消', onclick: closeModal }),
       el('button', { class: 'btn btn--accent', text: '提交新增', onclick: async () => {
         try {
           const publication = Object.fromEntries(mainRows.map(([k, r]) => [k, readValue(r)]));
           const authorIds = authors.value.split(',').map((s) => s.trim()).filter(Boolean);
           await api('/api/rows', { method: 'POST', headers: { 'Content-Type': 'application/json' },
             body: JSON.stringify({ table, publication, author_ids: authorIds }) });
           closeModal(); toast('新增已提交'); await refreshMeta(); openEntity(table);
         } catch (error) { toast(error.message, true); }
       } })]);
    return;
  }

  const rows = group(spec.label, table);
  modalShell('新增' + spec.label, '', [groups[0]],
    [el('button', { class: 'btn btn--ghost', text: '取消', onclick: closeModal }),
     el('button', { class: 'btn btn--accent', text: '提交新增', onclick: async () => {
       try {
         const data = Object.fromEntries(rows.map(([k, r]) => [k, readValue(r)]));
         await api('/api/rows', { method: 'POST', headers: { 'Content-Type': 'application/json' },
           body: JSON.stringify({ table, data }) });
         closeModal(); toast('新增已提交'); await refreshMeta(); openEntity(table);
       } catch (error) { toast(error.message, true); }
     } })]);
}

async function openUpdate(table, record) {
  const spec = META.tables[table];
  const rows = [];
  const grid = el('div', { class: 'fgrid' });
  for (const key of Object.keys(spec.fields)) {
    if (spec.keys.includes(key)) continue;
    if (table === 'lab_member' && key === 'member_type') continue;
    const row = fieldRow(table, key, record[key], true);
    rows.push([key, row]);
    grid.append(row);
  }
  const bodyNodes = [el('p', { class: 'sec-note', style: 'margin:0 0 12px',
    text: '留空会保留原值。需要清除可选信息时，勾选「清除此项」。' }), grid];
  let subRows = null;
  if (table === 'lab_member') {
    try {
      const detail = (await api('/api/member_detail?member_id=' + encodeURIComponent(record.member_id))).detail;
      const subTable = detail.subtype_table;
      const subSpec = META.tables[subTable];
      const subGrid = el('div', { class: 'fgrid' });
      subRows = [];
      for (const skey of Object.keys(subSpec.fields)) {
        if (subSpec.keys.includes(skey)) continue;
        const srow = fieldRow(subTable, skey, detail.subtype[skey], true);
        subRows.push([skey, srow]);
        subGrid.append(srow);
      }
      bodyNodes.push(el('div', { class: 'fgroup' },
        el('h4', { text: subSpec.label }), subGrid));
    } catch (error) { /* 无法加载子类资料时退回仅改主表 */ }
  }
  modalShell('修改' + spec.label, spec.keys.map((k) => labelOf(k) + ' ' + record[k]).join('，'),
    bodyNodes,
    [el('button', { class: 'btn btn--ghost', text: '取消', onclick: closeModal }),
     el('button', { class: 'btn btn--accent', text: '提交修改', onclick: async () => {
       try {
         const payload = { table, key: spec.keys.map((k) => record[k]), changes: readChanges(rows) };
         if (subRows) {
           payload.subtype_changes = readChanges(subRows);
         }
         const result = await api('/api/record', { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
           body: JSON.stringify(payload) });
         closeModal(); toast(result.message); await refreshMeta(); openEntity(table);
       } catch (error) { toast(error.message, true); }
     } })]);
}

function openReassignLeader(project) {
  const leaderInput = el('input', { class: 'fcontrol', type: 'text', placeholder: '输入新负责人教师编号（如 F002）' });
  attachDatalist(leaderInput, 'faculty');
  const hoursInput = el('input', { class: 'fcontrol', type: 'text', value: '0', placeholder: '若原无参与记录时的每周工时（0-168）' });
  modalShell('更换项目负责人 · ' + project.project_id,
    project.title + '（当前负责人：' + project.leader_id + '）',
    [el('p', { class: 'sec-note', style: 'margin:0 0 14px',
        text: '请选择一名教师。如果这位教师还没参加项目，系统会同时把他加入。' }),
     el('div', { class: 'fgrid' },
       el('div', { class: 'frow' }, el('div', null, el('span', { class: 'flabel', text: '新负责人' })), leaderInput),
       el('div', { class: 'frow' }, el('div', null, el('span', { class: 'flabel', text: '每周工时' })), hoursInput))],
    [el('button', { class: 'btn btn--ghost', text: '取消', onclick: closeModal }),
     el('button', { class: 'btn btn--accent', text: '确认更换', onclick: async () => {
       try {
         await api('/api/reassign_leader', {
           method: 'POST', headers: { 'Content-Type': 'application/json' },
           body: JSON.stringify({
             project_id: project.project_id,
             new_leader_id: leaderInput.value.trim(),
             weekly_hours: hoursInput.value.trim(),
           }),
         });
         closeModal(); toast('已更换项目负责人'); await refreshMeta(); openEntity('research_project');
       } catch (error) { toast(error.message, true); }
     } })]);
}

function openDelete(table, record) {
  const spec = META.tables[table];
  const confirmInput = el('input', { type: 'text', placeholder: '输入 DELETE 以确认' });
  const confirmButton = el('button', { class: 'btn btn--danger', text: '确认删除', disabled: 'disabled' });
  confirmInput.addEventListener('input', () => {
    if (confirmInput.value.trim() === 'DELETE') confirmButton.removeAttribute('disabled');
    else confirmButton.setAttribute('disabled', 'disabled');
  });
  const detail = el('div', { class: 'fgrid' },
    ...spec.keys.map((k) => el('div', { class: 'frow' },
      el('div', null, el('span', { class: 'flabel', text: labelOf(k) })),
      el('div', { class: 'mono', style: 'font-size:13px', text: pretty(record[k]) }))));
  confirmButton.addEventListener('click', async () => {
    try {
      await api('/api/record', { method: 'DELETE', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ table, key: spec.keys.map((k) => record[k]) }) });
      closeModal(); toast('删除已提交'); await refreshMeta(); openEntity(table);
    } catch (error) { toast(error.message, true); }
  });
  modalShell('删除' + spec.label, '',
    [detail,
     el('div', { class: 'warnbox', text: '相关记录可能一并删除。仍负责项目的成员须先交接负责人。' }),
     el('div', { class: 'frow' }, el('div', null, el('span', { class: 'flabel', text: '确认' })), confirmInput)],
    [el('button', { class: 'btn btn--ghost', text: '取消', onclick: closeModal }), confirmButton]);
}

async function openMemberDetail(memberId) {
  try {
    const data = await api('/api/member_detail?member_id=' + encodeURIComponent(memberId));
    const detail = data.detail;
    const kv = (obj, table) => el('dl', { class: 'detail-kv' },
      ...Object.entries(obj || {}).map(([k, v]) => el('div', null,
        el('dt', { text: META.tables[table]?.fields[k]?.label || labelOf(k) }),
        el('dd', { text: pretty(v) }))));
    const partNode = detail.participations.length
      ? dataTable(detail.participations, false)
      : [el('p', { class: 'empty', text: '无参与项目。' })];
    const mentorNode = detail.mentor
      ? [kv(detail.mentor, 'mentorship')]
      : [el('p', { class: 'empty', text: '暂无导师记录。' })];
    const menteesNode = detail.mentees.length
      ? dataTable(detail.mentees, false)
      : [el('p', { class: 'empty', text: '未指导其他成员。' })];
    modalShell('成员完整详情 · ' + detail.member.full_name,
      detail.member.member_id + ' · ' + detail.subtype_table,
      [el('div', { class: 'fgroup' }, el('h4', { text: '基本资料' }), kv(detail.member, 'lab_member')),
       el('div', { class: 'fgroup' }, el('h4', { text: META.tables[detail.subtype_table].label }), kv(detail.subtype, detail.subtype_table)),
       el('div', { class: 'fgroup' }, el('h4', { text: '参与项目（' + detail.participations.length + '）' }), ...partNode),
       el('div', { class: 'fgroup' }, el('h4', { text: '指导关系' }), ...mentorNode, ...menteesNode)],
      [el('button', { class: 'btn btn--accent', text: '关闭', onclick: closeModal })]);
  } catch (error) {
    toast(error.message, true);
  }
}

/* --------------------------------------------------------------- reports */
async function reportParamControl(name, key) {
  const wrap = el('label', null, el('div', { class: 'plabel', text: labelOf(key) }));
  if (key === 'end_before') {
    const input = el('input', { type: 'date', value: '2025-01-01' });
    input.dataset.key = key;
    wrap.append(input);
    return wrap;
  }
  const source = { project_id: 'research_project', grant_id: 'research_grant',
                   equipment_id: 'equipment' }[key];
  const select = el('select');
  select.dataset.key = key;
  wrap.append(select);
  const data = await api('/api/rows?table=' + source);
  const keys = META.tables[source].keys;
  const labelKey = { research_project: 'title', research_grant: 'funding_agency',
                     equipment: 'equipment_name' }[source];
  for (const row of data.rows) {
    select.append(el('option', { value: row[keys[0]], text: row[keys[0]] + '  ' + row[labelKey] }));
  }
  return wrap;
}

function formatUsd(amount) {
  const [dollars, cents = ''] = String(amount).split('.');
  return BigInt(dollars).toLocaleString('en-US') + '.' + cents.padEnd(2, '0') + ' USD';
}

function renderBars(rows, labelFn, valueFn, formatValue) {
  if (!rows.length) return null;
  const maxVal = Math.max(...rows.map((row) => Number(valueFn(row))), 1);
  return el('div', { class: 'bars' }, ...rows.map((r) => {
    const val = valueFn(r);
    const pct = Math.max(2, Math.round((Number(val) / maxVal) * 100));
    return el('div', { class: 'bar-row' },
      el('div', { text: labelFn(r) }),
      el('div', { class: 'bar-track' }, el('div', { class: 'bar-fill', style: 'width:' + pct + '%' })),
      el('div', { class: 'bar-val', text: formatValue(val) }));
  }));
}

function majorYearMatrix(rows) {
  const years = [...new Set(rows.map((r) => r.publication_year))].sort((a, b) => a - b);
  const majors = [...new Set(rows.map((r) => r.major))].sort();
  const map = new Map(rows.map((r) => [r.major + '|' + r.publication_year, r.publication_count]));
  const head = el('tr', null, el('th', { text: '专业 \\ 年份' }), ...years.map((y) => el('th', { text: String(y) })), el('th', { text: '合计' }));
  const body = majors.map((major) => {
    let total = 0;
    const cells = years.map((y) => {
      const n = map.get(major + '|' + y) || 0;
      total += n;
      return el('td', { class: 'num', text: String(n) });
    });
    return el('tr', null, el('td', { text: major }), ...cells, el('td', { class: 'num', style: 'font-weight:700', text: String(total) }));
  });
  return el('div', { class: 'table-wrap' },
    el('table', { class: 'data' }, el('thead', null, head), el('tbody', null, ...body)));
}

async function openReport(name) {
  showView('menu' + PANEL_OF[name], true);
  setActive(PANEL_OF[name], name);
  const definition = META.reports.find((r) => r.name === name);
  const panel = $('#panel' + PANEL_OF[name]);
  const paramsBar = el('div', { class: 'params' });
  const holder = el('div');
  const sqlPre = el('pre', { text: definition.sql });
  const explainPre = el('pre', { text: '正在读取查询计划…' });
  const explainDetails = el('details', { class: 'sql' },
    el('summary', { text: '查看查询计划' }), explainPre);
  let lastQuery = '';
  explainDetails.addEventListener('toggle', async () => {
    if (!explainDetails.open) return;
    explainPre.textContent = '正在执行 EXPLAIN…';
    try {
      const data = await api('/api/explain?name=' + name + lastQuery);
      explainPre.textContent = data.plan;
    } catch (error) {
      explainPre.textContent = 'EXPLAIN 失败：' + error.message;
    }
  });
  panel.replaceChildren(
    el('div', { class: 'panel-head' }, el('h3', { text: definition.title })),
    REPORT_NOTES[name] ? el('p', { class: 'sec-note', style: 'margin:0 0 16px', text: REPORT_NOTES[name] }) : null,
    paramsBar, holder,
    el('details', { class: 'sql' }, el('summary', { text: '查看 SQL' }), sqlPre),
    explainDetails);
  for (const key of definition.params) {
    const control = await reportParamControl(name, key);
    if (definition.all) {
      const select = control.querySelector('select');
      if (select) select.append(el('option', { value: '', text: '全部（留空）' }));
    }
    paramsBar.append(control);
  }
  if (definition.filter_param) {
    const control = await reportParamControl(name, definition.filter_param);
    const select = control.querySelector('select');
    if (select) {
      select.prepend(el('option', { value: '', text: '全部项目（留空）' }));
      select.value = '';
    }
    paramsBar.append(control);
  }
  let matrixMode = false;
  const run = async () => {
    holder.replaceChildren(el('p', { class: 'empty', text: '查询中…' }));
    try {
      const parts = [];
      let listAll = false;
      let filtered = false;
      for (const control of paramsBar.children) {
        const input = control.querySelector('select,input');
        if (!input || !input.dataset.key) continue;  // 无参数报表只有运行按钮
        if (input.value === '') {
          if (definition.all) listAll = true;
          continue;
        }
        if (definition.filter_param && input.dataset.key === definition.filter_param) filtered = true;
        parts.push(input.dataset.key + '=' + encodeURIComponent(input.value));
      }
      const query = listAll ? '&all=1' : (parts.length ? '&' + parts.join('&') : '');
      lastQuery = query;
      sqlPre.textContent = (listAll && definition.all_sql) ? definition.all_sql
        : (filtered && definition.filter_sql) ? definition.filter_sql
        : definition.sql;
      explainDetails.open = false;
      const data = await api('/api/report?name=' + name + query);
      const nodes = [];
      if (name === 'top_funded_projects') {
        const bar = renderBars(data.rows, (r) => r.project_id + ' ' + r.title, (r) => r.total_funding_usd, formatUsd);
        if (bar) nodes.push(bar);
      } else if (name === 'top_student_years') {
        const bar = renderBars(data.rows, (r) => r.publication_year + ' 年', (r) => r.publication_count,
          (count) => count.toLocaleString('en-US') + ' 篇');
        if (bar) nodes.push(bar);
      }
      if (name === 'student_publications_by_major_year' && data.rows.length) {
        const toggleBtn = el('button', {
          type: 'button', class: 'btn btn--ghost btn--sm', style: 'margin-bottom:10px',
          text: matrixMode ? '显示分组明细' : '显示专业 × 年份矩阵',
          onclick: () => { matrixMode = !matrixMode; run(); },
        });
        nodes.push(toggleBtn);
        nodes.push(matrixMode ? majorYearMatrix(data.rows) : dataTable(data.rows, false)[0]);
      } else {
        nodes.push(...dataTable(data.rows, false));
      }
      nodes.push(el('p', { class: 'countline', text: '共 ' + data.rows.length + ' 条记录' }));
      holder.replaceChildren(...nodes);
    } catch (error) {
      holder.replaceChildren(el('p', { class: 'empty', text: '查询失败：' + error.message }));
    }
  };
  paramsBar.append(el('button', { class: 'btn btn--accent', text: '查询', onclick: run }));
  await run();
}

/* ---------------------------------------------------------------- menus */
const PANEL_OF = {};
for (const table of MENUS[1].entities.concat(MENUS[1].reports)) PANEL_OF[table] = 1;
for (const table of MENUS[2].entities.concat(MENUS[2].reports)) PANEL_OF[table] = 2;
for (const table of MENUS[3].entities.concat(MENUS[3].reports)) PANEL_OF[table] = 3;

function setActive(panelIdx, key) {
  const list = $('#fn' + panelIdx);
  if (!list) return;
  for (const button of list.querySelectorAll('button')) {
    const active = button.dataset.key === key;
    button.classList.toggle('on', active);
    if (active) button.setAttribute('aria-current', 'true');
    else button.removeAttribute('aria-current');
  }
}

function renderMenu(index) {
  const list = $('#fn' + index);
  const entityButtons = MENUS[index].entities.map((table) => el('button', {
    'data-key': table,
    text: META.tables[table].label,
    onclick: () => openEntity(table),
  }));
  const reportButtons = MENUS[index].reports.map((name) => el('button', {
    'data-key': name,
    text: META.reports.find((r) => r.name === name).title,
    onclick: () => openReport(name),
  }));
  list.replaceChildren(
    el('h4', { text: '数据维护' }), ...entityButtons,
    el('h4', { text: '查询与报表' }), ...reportButtons);
}

/* ---------------------------------------------------------------- schema */
const NODE_POS = {
  lab_member: [10, 10], faculty: [10, 84], student: [10, 158], external_collaborator: [10, 232],
  research_project: [260, 10], project_participation: [260, 84], research_grant: [260, 158], mentorship: [260, 232],
  equipment: [510, 10], device: [510, 84], equipment_usage: [510, 158], publication: [510, 232],
  authorship: [760, 158],
};
const NODE_W = 216;
const NODE_H = 46;

function jumpToTable(name) {
  if (PANEL_OF[name]) openEntity(name);
}

function renderSchema() {
  const grid = $('#schema-grid');
  grid.replaceChildren();
  const fkBySrc = {};
  for (const fk of META.foreign_keys) (fkBySrc[fk.src] = fkBySrc[fk.src] || []).push(fk);
  for (const [name, spec] of Object.entries(META.tables)) {
    const fks = fkBySrc[name] || [];
    const fkCols = new Set(fks.flatMap((fk) => fk.cols));
    const uqCols = new Set(spec.uniques || (META.uniques && META.uniques[name]) || []);
    grid.append(el('div', { class: 'tcard', title: '点击跳转到 ' + spec.label + ' 管理', onclick: () => jumpToTable(name) },
      el('span', { class: 'tcount', text: META.counts[name] + ' 行' }),
      el('div', { class: 'tname', text: name }),
      el('h3', { text: spec.label }),
      el('ul', null, ...Object.entries(spec.fields).map(([key, field]) => {
        const badges = [];
        if (spec.keys.includes(key)) badges.push(el('span', { class: 'badge', text: 'PK' }));
        if (fkCols.has(key)) badges.push(el('span', { class: 'badge', text: 'FK' }));
        if (uqCols.has(key)) badges.push(el('span', { class: 'badge uq', text: 'UQ' }));
        if (field.kind.endsWith('?')) badges.push(el('span', { class: 'badge null', text: 'NULL' }));
        return el('li', null,
          el('span', { class: 'fname', text: key }),
          badges.length ? el('span', { class: 'badges' }, ...badges) : null);
      }))));
  }

  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('viewBox', '0 0 990 292');
  const defs = document.createElementNS(svgNS, 'defs');
  const marker = document.createElementNS(svgNS, 'marker');
  marker.setAttribute('id', 'arrow'); marker.setAttribute('viewBox', '0 0 8 8');
  marker.setAttribute('refX', '7'); marker.setAttribute('refY', '4');
  marker.setAttribute('markerWidth', '7'); marker.setAttribute('markerHeight', '7');
  marker.setAttribute('orient', 'auto');
  const arrowPath = document.createElementNS(svgNS, 'path');
  arrowPath.setAttribute('d', 'M0,0 L8,4 L0,8 z'); arrowPath.setAttribute('class', 'arrow');
  marker.append(arrowPath); defs.append(marker); svg.append(defs);

  const boxOf = (table) => ({ x: NODE_POS[table][0], y: NODE_POS[table][1], w: NODE_W, h: NODE_H });
  const edges = [];
  const drawn = new Set();
  for (const fk of META.foreign_keys) {
    if (drawn.has(fk.src + '>' + fk.dst)) continue;  // mentorship 有两条自引用外键，图上一条线
    drawn.add(fk.src + '>' + fk.dst);
    const a = boxOf(fk.src); const b = boxOf(fk.dst);
    const leftToRight = b.x >= a.x + a.w;
    const rightToLeft = a.x >= b.x + b.w;
    let sx, sy, dx, dy;
    if (leftToRight) { sx = a.x + a.w; sy = a.y + a.h / 2; dx = b.x; dy = b.y + b.h / 2; }
    else if (rightToLeft) { sx = a.x; sy = a.y + a.h / 2; dx = b.x + b.w; dy = b.y + b.h / 2; }
    else { sx = a.x + a.w / 2; sy = a.y + (b.y > a.y ? a.h : 0); dx = b.x + b.w / 2; dy = b.y + (b.y > a.y ? 0 : b.h); }
    const midX = (sx + dx) / 2;
    const path = document.createElementNS(svgNS, 'path');
    const d = leftToRight || rightToLeft
      ? `M${sx},${sy} H${midX} V${dy} H${dx}`
      : `M${sx},${sy} V${dy}`;
    path.setAttribute('d', d);
    path.setAttribute('class', 'edge');
    path.setAttribute('marker-end', 'url(#arrow)');
    path.dataset.src = fk.src; path.dataset.dst = fk.dst;
    svg.append(path); edges.push(path);
  }
  for (const [name, spec] of Object.entries(META.tables)) {
    const box = boxOf(name);
    const g = document.createElementNS(svgNS, 'g');
    g.setAttribute('class', 'node');
    const rect = document.createElementNS(svgNS, 'rect');
    rect.setAttribute('x', box.x); rect.setAttribute('y', box.y);
    rect.setAttribute('width', box.w); rect.setAttribute('height', box.h);
    const text = document.createElementNS(svgNS, 'text');
    text.setAttribute('x', box.x + 10); text.setAttribute('y', box.y + 19);
    text.textContent = name;
    const sub = document.createElementNS(svgNS, 'text');
    sub.setAttribute('x', box.x + 10); sub.setAttribute('y', box.y + 34);
    sub.setAttribute('class', 'cnt');
    sub.textContent = spec.label + ' · ' + META.counts[name];
    g.append(rect, text, sub);
    g.addEventListener('mouseenter', () => {
      for (const path of edges) {
        path.classList.toggle('hl', path.dataset.src === name || path.dataset.dst === name);
      }
    });
    g.addEventListener('mouseleave', () => {
      for (const path of edges) path.classList.remove('hl');
    });
    g.addEventListener('click', () => jumpToTable(name));
    svg.append(g);
  }
  $('#diagram').replaceChildren(svg);
}

/* ---------------------------------------------------------------- static */
function setConnection(ready) {
  const status = $('#connection');
  status.dataset.state = ready ? 'ready' : 'error';
  status.textContent = ready ? '数据库已连接' : '连接失败';
}

async function loadOverview(refresh = false) {
  const errorBox = $('#overview-error');
  const button = $('#refresh-overview');
  button.disabled = true;
  errorBox.hidden = true;
  try {
    const firstLoad = !META;
    if (firstLoad || refresh) {
      await refreshMeta();
    }
    if (firstLoad) {
      renderMenu(1); renderMenu(2); renderMenu(3);
      renderIntegrity();
    }
    const [projects, equipment] = await Promise.all([
      api('/api/report?name=project_status&all=1'),
      api('/api/report?name=equipment_status&all=1'),
    ]);
    const today = shanghaiNowString().slice(0, 10);
    const active = projects.rows.filter((p) => p.status === 'active' && p.start_date <= today);
    const occupied = equipment.rows.reduce((total, row) => total + row.in_use_device_count, 0);
    const metrics = [
      ['实验室成员', META.counts.lab_member, META.counts.faculty + ' 名教师 · ' + META.counts.student + ' 名学生'],
      ['进行中项目', active.length, '共 ' + projects.rows.length + ' 个项目'],
      ['使用中装置', occupied, '共 ' + META.counts.device + ' 台装置'],
      ['已登记成果', META.counts.publication, META.counts.research_grant + ' 笔科研资助'],
    ];
    $('#stats').replaceChildren(...metrics.map(([label, value, note]) =>
      el('div', null, el('dt', { text: label }), el('dd', { text: value }), el('p', { text: note }))));

    const projectRows = active.slice(0, 5).map((p) => el('tr', null,
      el('td', null,
        el('button', { type: 'button', class: 'inline-link', text: p.title,
          onclick: () => openEntity('research_project', p.project_id) }),
        el('small', { text: p.project_id })),
      el('td', { text: p.leader_name }),
      el('td', null, el('span', { class: 'status-pill active', text: STATUS_LABELS.active }))));
    $('#overview-projects').replaceChildren(projectRows.length
      ? el('table', { class: 'overview-table' },
        el('thead', null, el('tr', null, ...['项目', '负责人', '状态'].map((label) => el('th', { scope: 'col', text: label })))),
        el('tbody', null, ...projectRows))
      : el('p', { class: 'empty', text: '当前没有进行中的项目。' }));

    const devices = [...equipment.rows].sort((a, b) => b.in_use_device_count - a.in_use_device_count);
    $('#overview-equipment').replaceChildren(devices.length
      ? el('ul', { class: 'device-list' }, ...devices.slice(0, 5).map((item) =>
        el('li', null,
          el('button', { type: 'button', class: 'inline-link', text: item.equipment_name,
            onclick: () => openEntity('equipment', item.equipment_id) }),
          el('meter', { min: 0, max: item.device_count || 1, value: item.in_use_device_count,
            'aria-label': '使用中的装置数' }),
          el('span', { class: 'usage-n', text: item.in_use_device_count + ' / ' + item.device_count }))))
      : el('p', { class: 'empty', text: '尚无设备记录。' }));
    overviewLoaded = true;
    setConnection(true);
  } catch (error) {
    errorBox.textContent = '读取概览失败：' + error.message;
    errorBox.hidden = false;
    setConnection(false);
  } finally {
    button.disabled = false;
  }
}

function renderIntegrity() {
  const cards = [
    ['成员类型', '每位成员只能是教师、学生或外部合作者中的一种，须填写对应的资料。'],
    ['必填关联', '每位成员至少参加一个项目，负责人也须参加。每种设备至少有一台装置，每篇成果至少有一位作者。'],
    ['装置使用人数', '同一时刻至多三人使用一台装置。同一人使用同一台装置的时间不能重叠。'],
    ['时间与退役', '开始和结束时间均使用北京时间，不能填将来的时间。装置退役前须结束所有使用。'],
    ['同时登记', '两人同时登记同一台装置时，后提交的人要等前一笔结束后再检查人数。'],
    ['整表清空', '数据库拒绝用 TRUNCATE 一次清空整张表。'],
  ];
  $('#integrity-cards').replaceChildren(...cards.map(([k, p]) =>
    el('div', { class: 'card' }, el('div', { class: 'k', text: k }), el('p', { text: p }))));
  const sandboxBtns = $('#sandbox-buttons');
  if (sandboxBtns && !sandboxBtns.dataset.bound) {
    sandboxBtns.dataset.bound = '1';
    for (const btn of sandboxBtns.querySelectorAll('button[data-case]')) {
      btn.addEventListener('click', async () => {
        const out = $('#sandbox-out');
        out.replaceChildren(el('p', { class: 'empty', text: '正在试运行…' }));
        try {
          const data = await api('/api/sandbox_check', {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ case: btn.dataset.case }),
          });
          out.replaceChildren(el('div', { class: 'sandbox-res' },
            el('span', { class: 'tag', text: data.blocked ? '数据库已拒绝' : '数据库允许此操作' }),
            data.error));
        } catch (error) {
          out.replaceChildren(el('p', { class: 'empty', text: '试操作失败：' + error.message }));
        }
      });
    }
  }
}

async function loadSemanticsCompare() {
  const box = $('#semantics-box');
  if (!box) return;
  try {
    const c = (await api('/api/semantics_compare')).compare;
    const items = [];
    if (c.p001_funding) {
      items.push(el('div', { class: 'proof-item' },
        'P001 逐笔相加为 ', el('strong', { text: c.p001_funding.sum_budget + ' 美元' }),
        '。把同金额的资助合并后只剩 ', el('span', { class: 'bad', text: c.p001_funding.sum_distinct + ' 美元' }), '。'));
    }
    if (c.top_mentors && c.top_mentors.length) {
      const m = c.top_mentors.map((x) => `${x.mentor_id} 有 ${x.distinct_pubs} 篇论文（${x.naive_rows} 条作者记录）`).join('，');
      items.push(el('div', { class: 'proof-item' },
        '导师发文按论文计数。', el('strong', { text: m }), '。'));
    }
    if (c.e001_projects) {
      items.push(el('div', { class: 'proof-item' },
        'E001 的使用者只列进行中的项目，共 ', el('strong', { text: c.e001_projects.active_rows + ' 行' }),
        '。算上其他状态会有 ', el('span', { class: 'bad', text: c.e001_projects.all_rows + ' 行' }), '。'));
    }
    box.replaceChildren(...items);
  } catch (error) {
    box.replaceChildren(el('p', { class: 'empty', text: '读取报表例子失败：' + error.message }));
  }
}

function renderVerify() {
  const v = META.verification || {};
  const result = (code) => code == null ? '未记录' : code === 0 ? '通过' : '未通过';
  const rows = [
    ['测试时间', v.verified_at ? new Date(v.verified_at).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }) : '—'],
    ['Python / PostgreSQL', (v.python || '—') + ' / ' + (v.postgresql || META.server_version)],
    ['自动化测试', v.unittest_count ? v.unittest_count + ' 项，' + result(v.unittest_exit_code) : '未记录'],
    ['单独运行 SQL', result(v.standalone_sql_exit_code)],
    ['终端演示', result(v.terminal_demo_exit_code)],
    ['样例数据', (v.total_sample_tuples ?? META.total_tuples) + ' 条记录'],
    ['同时登记装置', v.concurrency_test ? '第三人登记成功，第四人被拒绝。' : '未记录'],
  ];
  $('#verify-kv').replaceChildren(...rows.map(([k, value]) =>
    el('div', null, el('dt', { text: k }), el('dd', { text: String(value) }))));
  $('#foot-line').replaceChildren(
    el('div', { text: 'PostgreSQL ' + META.server_version }),
    el('div', { text: META.schema }));
}

/* ---------------------------------------------------------------- boot */
function showView(view, updateHash = false) {
  if (!Object.hasOwn(VIEW_LABELS, view)) return;
  if (updateHash && location.hash !== '#' + view) history.pushState(null, '', '#' + view);
  const changed = $('#' + view).hidden;
  for (const page of document.querySelectorAll('section[data-view]')) page.hidden = page.id !== view;
  for (const link of $('#navigation').querySelectorAll('a')) {
    if (link.hash === '#' + view) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  $('#view-label').textContent = VIEW_LABELS[view];
  if (changed) window.scrollTo(0, 0);
}

function route() {
  const requested = location.hash.slice(1);
  const view = Object.hasOwn(VIEW_LABELS, requested) ? requested : 'overview';
  if (META) {
    showView(view);
    if (view === 'menu1' && !$('#panel1').hasChildNodes()) return openEntity('lab_member');
    if (view === 'menu2' && !$('#panel2').hasChildNodes()) return openEntity('equipment');
    if (view === 'menu3' && !$('#panel3').hasChildNodes()) return openReport('top_funded_projects');
    if (view === 'integrity') loadSemanticsCompare();
  } else {
    showView('overview');
  }
  if (view === 'overview' && !overviewLoaded) return loadOverview();
}

$('#refresh-overview').addEventListener('click', () => loadOverview(true));
$('#open-projects').addEventListener('click', (event) => {
  if (!META) return;
  event.preventDefault();
  openEntity('research_project');
});
window.addEventListener('hashchange', () => {
  if (location.hash !== '#main') route();
});
loadOverview().then(route);

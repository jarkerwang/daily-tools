import {addDays, cleanLink, dateFromString, dateStatus, dateString, makeCalendar, matchesArchive, nextDue, parseNotice} from './logic.js';
import {all, completeDue, remove, save} from './storage.js';
import {readImage} from './ocr.js';

const find = id => document.getElementById(id);
const makeId = () => crypto.randomUUID();
const MAX_FILE = 50 * 1024 * 1024;
const types = {return: '退货截止', refund: '退款跟进', trial: '试用到期', renewal: '会员续费', other: '其他'};
let toastTimer;

function el(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attributes)) {
    if (key === 'class') node.className = value;
    else if (key === 'value') node.value = value;
    else node.setAttribute(key, value);
  }
  node.append(...children);
  return node;
}

function action(label, callback, className = 'quiet') {
  const button = el('button', {type: 'button', class: className}, label);
  button.addEventListener('click', event => {
    try { Promise.resolve(callback(event)).catch(showError); }
    catch (error) { showError(error); }
  });
  return button;
}

function notify(message, error = false) {
  const toast = find('activity');
  toast.textContent = message;
  toast.classList.toggle('error', error);
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, error ? 7500 : 3700);
}

function showError(error) {
  const message = error?.name === 'QuotaExceededError'
    ? '浏览器存储空间不足，请先导出需要保留的原始文件或改用更小的附件。'
    : error?.message || '操作失败，请重试。';
  notify(message, true);
}

function download(name, content, type) {
  const url = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], {type}));
  const link = el('a', {href: url, download: name});
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 15_000);
}

function tabs() {
  const views = ['notice', 'due', 'library'];
  const hash = location.hash.slice(1);
  const tab = views.includes(hash) ? hash : 'notice';
  for (const name of views) {
    find(name).hidden = name !== tab;
    const link = document.querySelector(`[data-tab="${name}"]`);
    if (name === tab) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (tab === 'due') refreshDue().catch(showError);
  if (tab === 'library') refreshArchive().catch(showError);
}

function bindForm(form, handler) {
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const submit = form.querySelector('button[type="submit"]');
    if (submit.disabled) return;
    submit.disabled = true;
    try { await handler(); }
    catch (error) { showError(error); }
    finally { submit.disabled = false; }
  });
}

async function imageText(file, status) {
  if (file.size > MAX_FILE) throw new Error('请选择不超过 50 MB 的图片。');
  status.hidden = false;
  try {
    const text = await readImage(file, message => { status.textContent = message; });
    status.textContent = '识别完成，请核对时间和文字。';
    return text;
  } catch (error) {
    status.textContent = '识别失败，可手动粘贴文字。';
    throw error;
  }
}

function editable(label, type, value, onInput, options = {}) {
  const field = type === 'textarea' ? el('textarea', {rows: '2', ...options}, value)
    : el('input', {type, value, ...options});
  field.addEventListener('input', () => onInput(field.value));
  return el('label', {}, label, field);
}

let noticeItems = [];
const noticeText = find('notice-text');
const noticeBase = find('notice-base');

function renderNotices() {
  const container = find('notice-results');
  container.replaceChildren(...noticeItems.map((item, index) => {
    const field = (label, type, key, options) => editable(label, type, item[key], value => { item[key] = value; }, options);
    return el('article', {class: 'record'},
      el('div', {class: 'row split'},
        el('span', {class: `badge ${item.uncertain ? 'warm' : ''}`}, item.uncertain ? '请核对' : `事项 ${index + 1}`),
        action('移除', () => { noticeItems = noticeItems.filter(candidate => candidate.id !== item.id); renderNotices(); }, 'quiet danger')),
      field('标题', 'text', 'title', {maxlength: '220'}),
      el('div', {class: 'form-grid'}, field('日期', 'date', 'date'), field('时间（留空为全天）', 'time', 'time')),
      field('地点（可选）', 'text', 'location', {maxlength: '220'}), field('原文与备注', 'textarea', 'notes', {maxlength: '12000'}));
  }));
  find('notice-count').textContent = `${noticeItems.length} 项`;
  for (const id of ['notice-hint', 'notice-export-row']) find(id).hidden = !noticeItems.length;
  find('notice-empty').hidden = Boolean(noticeItems.length);
  find('notice-export-error').textContent = '';
}

find('notice-example').addEventListener('click', () => {
  noticeBase.value = dateString();
  noticeText.value = '周五 17:00 前交回执，周六上午九点在东门集合，带身份证和水杯。';
  noticeText.focus();
});
find('notice-image').addEventListener('change', async event => {
  const input = event.currentTarget;
  const [file] = input.files;
  if (!file) return;
  input.disabled = true;
  try {
    const text = await imageText(file, find('notice-ocr'));
    noticeText.value = [noticeText.value.trim(), text].filter(Boolean).join('\n').slice(0, 12000);
  } catch (error) { showError(error); }
  finally { input.value = ''; input.disabled = false; }
});
bindForm(find('notice-form'), () => {
  const text = noticeText.value.trim();
  if (!text || !dateFromString(noticeBase.value)) throw new Error('请提供通知文字和有效的原始日期。');
  noticeItems = parseNotice(text, noticeBase.value).map(item => ({...item, id: makeId(), lead: 30}));
  renderNotices();
});
find('notice-manual').addEventListener('click', () => {
  noticeItems.push({id: makeId(), title: '', date: noticeBase.value, time: '', location: '', notes: '', lead: 30, uncertain: true});
  renderNotices();
  find('notice-results').lastElementChild.querySelector('input').focus();
});
find('notice-export').addEventListener('click', () => {
  try {
    download('群通知日历.ics', makeCalendar(noticeItems), 'text/calendar;charset=utf-8');
    find('notice-export-error').textContent = '把 .ics 文件导入系统日历即可。';
  } catch (error) { find('notice-export-error').textContent = error.message; }
});

const dueForm = find('due-form');
let dueRows = [];
let editingDue = null;

function resetDueForm() {
  editingDue = null;
  dueForm.reset();
  dueForm.elements.date.value = dateString();
  find('due-form-title').textContent = '添加一条记录';
  find('due-cancel').hidden = true;
}

function fillDue(row) {
  editingDue = row.id ? row : null;
  for (const key of ['title', 'kind', 'amount', 'date', 'time', 'repeat', 'lead', 'notes']) {
    dueForm.elements[key].value = row[key] ?? '';
  }
  find('due-form-title').textContent = row.id ? '编辑记录' : '添加一条记录';
  find('due-cancel').hidden = !row.id;
  dueForm.elements.title.focus();
}

function renderDue() {
  const today = new Date();
  const filter = find('due-filter').value;
  const pending = dueRows.filter(row => !row.done);
  const past = pending.filter(row => dateStatus(row, today) === 'late');
  const rows = dueRows.filter(row => filter === 'all' || (filter === 'done' ? row.done : !row.done));
  rows.sort((a, b) => Number(a.done) - Number(b.done) || `${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`));
  find('due-summary').textContent = pending.length ? `${pending.length} 项待处理 · ${past.length} 项已过期` : '待处理事项已清空';
  find('due-empty').hidden = Boolean(rows.length);
  find('due-export-row').hidden = !pending.length;
  const statuses = {done: ['已完成', 'neutral'], late: ['已过期', 'late'], soon: ['7 天内', 'warm'], later: ['待处理', '']};
  find('due-list').replaceChildren(...rows.map(row => {
    const [status, style] = statuses[dateStatus(row, today)];
    const amount = row.amount === '' ? '' : ` · ¥${Number(row.amount).toFixed(2)}`;
    const details = `${types[row.kind]} · ${row.date} ${row.time}${amount}`;
    const finish = !row.done && action(row.repeat === 'none' ? '标记完成' : '完成并建下期', async () => {
      await completeDue(row.id, current => {
        const date = nextDue(current.date, current.repeat, current.anchor);
        return date ? {...current, date, id: makeId(), done: false} : null;
      });
      if (editingDue?.id === row.id) resetDueForm();
      await refreshDue();
      notify(row.repeat === 'none' ? '已标记完成。' : '已标记完成，并记入下一期。');
    });
    return el('article', {class: 'record'},
      el('div', {class: 'row split'}, el('h3', {}, row.title), el('span', {class: `badge ${style}`}, status)),
      el('p', {class: 'hint'}, details), ...(row.notes ? [el('p', {}, row.notes)] : []),
      el('div', {class: 'row'}, ...[finish, action('编辑', () => fillDue(row)), action('删除', async () => {
        if (!confirm(`删除「${row.title}」？`)) return;
        await remove('due', row.id);
        if (editingDue?.id === row.id) resetDueForm();
        await refreshDue();
      }, 'quiet danger')].filter(Boolean)));
  }));
}

async function refreshDue() {
  dueRows = await all('due');
  renderDue();
}

bindForm(dueForm, async () => {
  const fields = Object.fromEntries(new FormData(dueForm));
  const date = dateFromString(fields.date);
  const title = fields.title.trim();
  if (!title || !date) throw new Error('请填写事项名称和有效日期。');
  const row = {...fields, title, lead: Number(fields.lead), id: editingDue?.id ?? makeId(), done: editingDue?.done ?? false,
    anchor: editingDue?.date === fields.date ? editingDue.anchor : date.getDate()};
  await save('due', row);
  resetDueForm();
  find('due-filter').value = row.done ? 'done' : 'pending';
  await refreshDue();
  notify('已保存记录。');
});
find('due-filter').addEventListener('change', renderDue);
find('due-cancel').addEventListener('click', resetDueForm);
find('due-example').addEventListener('click', () => fillDue({title: '运动鞋退货', kind: 'return', amount: '199', date: addDays(dateString(), 3), time: '18:00', repeat: 'none', lead: 1440, notes: '在店铺订单页提交售后申请。'}));
find('due-export').addEventListener('click', () => {
  try {
    const rows = dueRows.filter(row => !row.done);
    download('售后与续费提醒.ics', makeCalendar(rows), 'text/calendar;charset=utf-8');
    notify('已导出。打开 .ics 文件并添加到系统日历。');
  } catch (error) { showError(error); }
});

const archiveForm = find('archive-form');
let archiveRows = [];
let editingArchive = null;
let detached = false;
let thumbnailUrls = [];

function resetArchiveForm() {
  editingArchive = null;
  detached = false;
  archiveForm.reset();
  find('archive-form-title').textContent = '保存一份资料';
  find('archive-cancel').hidden = true;
  find('archive-ocr-status').hidden = true;
  updateArchiveFile();
}

function archiveFile() {
  return archiveForm.elements.file.files[0] || (detached ? null : editingArchive?.file) || null;
}

function updateArchiveFile() {
  const input = archiveForm.elements.file;
  const [file] = input.files;
  find('archive-file-name').textContent = file?.name || '单个文件最多 50 MB';
  find('archive-existing').hidden = !(editingArchive?.file && !detached && !file);
  find('archive-existing-name').textContent = editingArchive?.filename || '';
  find('archive-ocr').hidden = !archiveFile()?.type.startsWith('image/');
}

function fillArchive(row) {
  resetArchiveForm();
  editingArchive = row.id ? row : null;
  for (const key of ['title', 'link', 'notes']) archiveForm.elements[key].value = row[key] ?? '';
  find('archive-form-title').textContent = row.id ? '编辑资料' : '保存一份资料';
  find('archive-cancel').hidden = !row.id;
  updateArchiveFile();
  archiveForm.elements.title.focus();
}

function renderArchive() {
  const query = find('archive-search').value;
  const type = find('archive-filter').value;
  const rows = archiveRows.filter(row => (type === 'all' || row.kind === type) && matchesArchive(row, query));
  const kindNames = {image: '截图', file: '文件', link: '链接', note: '笔记'};
  thumbnailUrls.forEach(url => URL.revokeObjectURL(url));
  thumbnailUrls = [];
  find('archive-count').textContent = `${rows.length} 份`;
  find('archive-empty').hidden = Boolean(rows.length);
  find('archive-empty').querySelector('p').textContent = (query || type !== 'all')
    ? '没有找到匹配资料。' : '保存资料后，就可以在这里搜索。';
  find('archive-list').replaceChildren(...rows.map(row => {
    const preview = [];
    if (row.kind === 'image' && row.file.type !== 'image/svg+xml') {
      const url = URL.createObjectURL(row.file);
      thumbnailUrls.push(url);
      preview.push(el('img', {src: url, alt: '', class: 'thumb', loading: 'lazy'}));
    }
    const saved = el('div', {}, el('h3', {}, row.title), el('span', {class: 'hint'}, row.filename || row.link || new Date(row.updated).toLocaleDateString('zh-CN')));
    const buttons = [];
    if (row.file) buttons.push(action('下载原文件', () => download(row.filename, row.file), 'secondary'));
    if (row.link) buttons.push(el('a', {class: 'download', href: row.link, target: '_blank', rel: 'noopener noreferrer'}, '打开链接'));
    buttons.push(action('编辑', () => fillArchive(row)), action('删除', async () => {
      if (!confirm(`删除「${row.title}」？`)) return;
      await remove('archive', row.id);
      if (editingArchive?.id === row.id) resetArchiveForm();
      await refreshArchive();
    }, 'quiet danger'));
    const note = row.notes.length > 160 ? `${row.notes.slice(0, 160)}…` : row.notes;
    return el('article', {class: 'record'}, el('div', {class: 'row split'},
      el('div', {class: 'preview'}, ...preview, saved), el('span', {class: 'badge neutral'}, kindNames[row.kind])),
      ...(note ? [el('p', {}, note)] : []), el('div', {class: 'row'}, ...buttons));
  }));
}

async function refreshArchive() {
  archiveRows = (await all('archive')).sort((a, b) => b.updated - a.updated);
  renderArchive();
}

bindForm(archiveForm, async () => {
  const file = archiveFile();
  if (file?.size > MAX_FILE) throw new Error('请选择不超过 50 MB 的文件。');
  const link = cleanLink(archiveForm.elements.link.value);
  const notes = archiveForm.elements.notes.value.trim();
  const title = archiveForm.elements.title.value.trim() || file?.name || link || notes.slice(0, 32);
  if (!title) throw new Error('请输入标题或文字，或者选择要保存的资料。');
  const kind = file ? (file.type.startsWith('image/') ? 'image' : 'file') : link ? 'link' : 'note';
  await save('archive', {id: editingArchive?.id ?? makeId(), title, link, notes, file, filename: file?.name || '', kind, updated: Date.now()});
  resetArchiveForm();
  find('archive-filter').value = 'all';
  find('archive-search').value = '';
  await refreshArchive();
  notify('资料已保存。');
});
find('archive-file').addEventListener('change', updateArchiveFile);
find('archive-search').addEventListener('input', renderArchive);
find('archive-filter').addEventListener('change', renderArchive);
find('archive-cancel').addEventListener('click', resetArchiveForm);
find('archive-detach').addEventListener('click', () => { detached = true; updateArchiveFile(); });
find('archive-example').addEventListener('click', () => fillArchive({title: '厨房装修报价', notes: '橱柜台面选石英石，安装时间待确认。试着搜索「石英石」。'}));
find('archive-ocr').addEventListener('click', async event => {
  const source = archiveFile();
  if (!source) return;
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const value = await imageText(source, find('archive-ocr-status'));
    if (archiveFile() === source) {
      const notes = archiveForm.elements.notes;
      notes.value = [notes.value.trim(), value].filter(Boolean).join('\n').slice(0, 24000);
    }
  } catch (error) { showError(error); }
  finally { button.disabled = false; }
});

find('start-warning').hidden = true;
noticeBase.value = dateString();
resetDueForm();
window.addEventListener('hashchange', tabs);
// Keep the selected tool when the keyboard skip link moves focus to main.
document.querySelector('.skip').addEventListener('click', event => {
  event.preventDefault();
  const main = find('main');
  main.tabIndex = -1;
  main.focus();
});
window.addEventListener('focus', () => {
  if (!find('due').hidden) refreshDue().catch(showError);
  if (!find('library').hidden) refreshArchive().catch(showError);
});
tabs();

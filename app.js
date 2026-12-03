import * as store from './store.js';
import { extractFromCapture } from './ocr.js';

const $ = s => document.querySelector(s);
const form = $('#form');

let editingId = null;   // 수정 중인 기록 id (null = 새 기록)
let result = '';        // 탈출여부
let sort = { key: 'seq', dir: 'desc' };
const filter = { wide: '', area: '', chain: '', score: '', from: '', to: '', result: '', norevisit: false };

// ---------- 공통 ----------
let toastTimer;
function toast(msg, ms = 2200) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), ms);
}
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const monthToDot = m => (m ? m.replace('-', '.') : '');           // 2026-12 → 2026.12
const dotToMonth = d => (/^\d{4}\.\d{1,2}$/.test(d || '') ? d.replace(/\.(\d)$/, '.0$1').replace('.', '-') : '');
const thisMonth = () => new Date().toISOString().slice(0, 7);
const escaped = r => (r || '').includes('O');

function updateCount() {
  const rows = store.all();
  $('#count').textContent = `방문 ${store.nextSeq() - 1}회 · 테마 ${rows.filter(r => !r.revisit).length}개`;
}

// ---------- 탭 ----------
function showTab(name) {
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  $('#view-input').classList.toggle('hidden', name !== 'input');
  $('#view-list').classList.toggle('hidden', name !== 'list');
  if (name === 'list') renderList();
}
document.querySelectorAll('#tabs button').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));

// ---------- 입력 ----------
function setScore(v) {
  v = Math.max(0, Math.min(10, Math.round(v * 2) / 2));
  $('#score').value = v;
  $('#score').dataset.set = '1';
  $('#score-out').textContent = v;
  $('#stars-fg').style.setProperty('--clip', `${100 - v * 10}%`);
}
function clearScore() {
  $('#score').value = 0;
  delete $('#score').dataset.set;
  $('#score-out').textContent = '–';
  $('#stars-fg').style.setProperty('--clip', '100%');
}
$('#score').addEventListener('input', e => setScore(+e.target.value));
document.querySelectorAll('.step').forEach(b =>
  b.addEventListener('click', () => setScore(+$('#score').value + +b.dataset.step)));

function setResult(v) {
  result = v;
  document.querySelectorAll('#result-chips button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
}
document.querySelectorAll('#result-chips button').forEach(b =>
  b.addEventListener('click', () => setResult(result === b.dataset.v ? '' : b.dataset.v)));

function fillDatalists() {
  const f = form.elements;
  const opt = list => list.map(v => `<option value="${esc(v)}">`).join('');
  $('#dl-wide').innerHTML = opt(store.distinct('wide'));
  $('#dl-area').innerHTML = opt(store.distinct('area', r => !f.wide.value || r.wide === f.wide.value));
  $('#dl-chain').innerHTML = opt(store.distinct('chain'));
  $('#dl-branch').innerHTML = opt(store.distinct('branch', r => !f.chain.value || r.chain === f.chain.value));
}
form.elements.wide.addEventListener('change', fillDatalists);
form.elements.chain.addEventListener('change', () => {
  fillDatalists();
  // 체인+매장이 이미 있으면 광역/지역 자동 채움
  autofillPlace();
});
form.elements.branch.addEventListener('change', autofillPlace);
function autofillPlace() {
  const f = form.elements;
  if (f.wide.value && f.area.value) return;
  const hit = store.all().find(r => r.chain === f.chain.value && (!f.branch.value || r.branch === f.branch.value));
  if (hit) { f.wide.value ||= hit.wide; f.area.value ||= hit.area; }
}

// 재방문 감지
function checkRevisit() {
  const f = form.elements;
  const prev = store.findPrevious(f.theme.value.trim(), f.chain.value.trim(), editingId);
  const badge = $('#revisit-badge');
  if (prev) {
    badge.textContent = `↺ 재방문 · 이전 #${prev.seq} ${prev.visited} ${prev.score}점`;
    badge.classList.remove('hidden');
    if (!editingId) f.revisit.checked = true;
  } else {
    badge.classList.add('hidden');
    if (!editingId) f.revisit.checked = false;
  }
}
form.elements.theme.addEventListener('change', checkRevisit);
form.elements.chain.addEventListener('change', checkRevisit);

function resetForm() {
  editingId = null;
  form.reset();
  form.elements.visited.value = thisMonth();
  clearScore();
  setResult('');
  $('#form-seq').textContent = `#${store.nextSeq()} 새 기록`;
  $('#revisit-badge').classList.add('hidden');
  $('#btn-delete').classList.add('hidden');
  $('#btn-reset').textContent = '비우기';
  $('#ocr').classList.add('hidden');
  fillDatalists();
}

function editRecord(id) {
  const r = store.get(id);
  if (!r) return;
  editingId = id;
  const f = form.elements;
  for (const k of ['theme', 'wide', 'area', 'chain', 'branch', 'review']) f[k].value = r[k] || '';
  f.visited.value = dotToMonth(r.visited);
  f.revisit.checked = !!r.revisit;
  setScore(r.score);
  setResult(r.result);
  $('#form-seq').textContent = `#${r.seq} 수정 중`;
  $('#btn-delete').classList.remove('hidden');
  $('#btn-reset').textContent = '취소';
  checkRevisit();
  fillDatalists();
  showTab('input');
  $('#view-input').scrollTop = 0;
}

form.addEventListener('submit', e => {
  e.preventDefault();
  const f = form.elements;
  if (!$('#score').dataset.set) return toast('만족도를 매겨 주세요');
  if (!result) return toast('탈출여부를 선택해 주세요');
  const base = editingId ? store.get(editingId) : {};
  const rec = {
    ...base,
    theme: f.theme.value.trim(), wide: f.wide.value.trim(), area: f.area.value.trim(),
    chain: f.chain.value.trim(), branch: f.branch.value.trim(),
    score: +$('#score').value, visited: monthToDot(f.visited.value), result,
    review: f.review.value.trim(), revisit: f.revisit.checked,
  };
  const saved = store.save(rec);
  toast(editingId ? `#${saved.seq} 수정됨` : `${saved.seq}번째 방탈출 저장됨 🎉`);
  const wasEdit = !!editingId;
  resetForm();
  updateCount();
  if (wasEdit) showTab('list');
});

$('#btn-reset').addEventListener('click', () => {
  const wasEdit = !!editingId;
  resetForm();
  if (wasEdit) showTab('list');
});
$('#btn-delete').addEventListener('click', () => {
  const r = store.get(editingId);
  if (!r || !confirm(`#${r.seq} ${r.theme} 기록을 삭제할까요?`)) return;
  store.remove(editingId);
  toast('삭제됨');
  resetForm();
  updateCount();
  showTab('list');
});

// 캡처 → 자동 채우기
$('#btn-capture').addEventListener('click', () => $('#file-capture').click());
$('#file-capture').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  $('#loading').classList.remove('hidden');
  try {
    const info = await extractFromCapture(file, store.all(), msg => { $('#loading-text').textContent = msg; });
    const f = form.elements;
    for (const k of ['theme', 'wide', 'area', 'chain', 'branch']) if (info[k]) f[k].value = info[k];
    checkRevisit();
    fillDatalists();
    showOcrChips(info.lines);
    toast(info.theme ? '불러왔어요. 틀린 칸은 아래 인식된 글자를 눌러 고쳐 주세요' : '테마명을 못 찾았어요. 아래 글자를 눌러 채워 주세요', 3500);
  } catch (err) {
    console.error(err);
    toast(navigator.onLine ? '글자 인식에 실패했어요 — 직접 입력해 주세요' : '처음 한 번은 인터넷 연결이 필요해요', 3500);
  } finally {
    $('#loading').classList.add('hidden');
    $('#loading-text').textContent = '캡처 읽는 중…';
  }
});

// 인식된 줄 칩: 탭하면 마지막으로 선택한 칸(기본 테마명)에 들어감
let targetField = 'theme';
for (const k of ['theme', 'wide', 'area', 'chain', 'branch'])
  form.elements[k].addEventListener('focus', () => {
    targetField = k;
    $('#ocr-target').textContent = form.elements[k].closest('label').firstChild.textContent.trim();
  });
function showOcrChips(lines) {
  const box = $('#ocr');
  if (!lines?.length) return box.classList.add('hidden');
  $('#ocr-chips').innerHTML = lines.map(t => `<button type="button">${esc(t)}</button>`).join('');
  box.classList.remove('hidden');
}
$('#ocr-chips').addEventListener('click', e => {
  if (e.target.tagName !== 'BUTTON') return;
  form.elements[targetField].value = e.target.textContent;
  if (targetField === 'theme' || targetField === 'chain') checkRevisit();
  fillDatalists();
});
$('#ocr-close').addEventListener('click', () => $('#ocr').classList.add('hidden'));

// ---------- 조회 ----------
const SORTABLE = ['seq', 'theme', 'score', 'visited', 'chain', 'wide'];
$('#thead').innerHTML = store.COLUMNS.map(([k, label]) =>
  `<th data-k="${k}" class="${SORTABLE.includes(k) ? 'sortable' : ''}">${label}</th>`).join('');
$('#thead').addEventListener('click', e => {
  const k = e.target.dataset?.k;
  if (!SORTABLE.includes(k)) return;
  sort = sort.key === k ? { key: k, dir: sort.dir === 'asc' ? 'desc' : 'asc' }
    : { key: k, dir: ['score', 'seq', 'visited'].includes(k) ? 'desc' : 'asc' };
  renderList();
});

function options(sel, list, allLabel, current) {
  sel.innerHTML = `<option value="">${allLabel}</option>` +
    list.map(v => `<option value="${esc(v)}"${v === current ? ' selected' : ''}>${esc(v)}</option>`).join('');
}
function buildFilters() {
  options($('#f-wide'), store.distinct('wide'), '전체', filter.wide);
  options($('#f-area'), store.distinct('area', r => !filter.wide || r.wide === filter.wide), '전체', filter.area);
  options($('#f-chain'), store.distinct('chain', r => !filter.wide || r.wide === filter.wide), '전체', filter.chain);
  const scoreOpts = ['10', '9.5', '9', '8.5', '8', '7', '6', '5'];
  $('#f-score').innerHTML = '<option value="">전체</option>' +
    scoreOpts.map(v => `<option value="${v}"${v === filter.score ? ' selected' : ''}>${v}점 이상</option>`).join('');
  const years = [...new Set(store.all().map(r => (r.visited || '').slice(0, 4)).filter(Boolean))].sort();
  options($('#f-from'), years, '처음', filter.from);
  options($('#f-to'), years, '지금', filter.to);
}
const bindFilter = (id, key, rebuild) => $(id).addEventListener('change', e => {
  filter[key] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
  if (key === 'wide') { filter.area = ''; filter.chain = ''; }
  if (rebuild) buildFilters();
  renderList();
});
bindFilter('#f-wide', 'wide', true);
bindFilter('#f-area', 'area');
bindFilter('#f-chain', 'chain');
bindFilter('#f-score', 'score');
bindFilter('#f-from', 'from');
bindFilter('#f-to', 'to');
bindFilter('#f-result', 'result');
bindFilter('#f-norevisit', 'norevisit');
$('#q').addEventListener('input', () => renderList());
$('#btn-filter').addEventListener('click', () => $('#filters').classList.toggle('hidden'));
$('#btn-clear').addEventListener('click', () => {
  Object.assign(filter, { wide: '', area: '', chain: '', score: '', from: '', to: '', result: '', norevisit: false });
  $('#f-result').value = '';
  $('#f-norevisit').checked = false;
  $('#q').value = '';
  buildFilters();
  renderList();
});

function filtered() {
  const q = $('#q').value.trim().toLowerCase();
  return store.all().filter(r => {
    if (filter.wide && r.wide !== filter.wide) return false;
    if (filter.area && r.area !== filter.area) return false;
    if (filter.chain && r.chain !== filter.chain) return false;
    if (filter.score && r.score < +filter.score) return false;
    const y = (r.visited || '').slice(0, 4);
    if (filter.from && y < filter.from) return false;
    if (filter.to && y > filter.to) return false;
    if (filter.result === 'o' && !escaped(r.result)) return false;
    if (filter.result === 'x' && escaped(r.result)) return false;
    if (filter.norevisit && r.revisit) return false;
    if (q && ![r.theme, r.chain, r.branch, r.area, r.review].some(v => (v || '').toLowerCase().includes(q))) return false;
    return true;
  });
}

function renderList() {
  buildFilters();
  const rows = filtered();
  const { key, dir } = sort;
  const m = dir === 'asc' ? 1 : -1;
  rows.sort((a, b) => {
    const x = a[key], y = b[key];
    const c = typeof x === 'number' ? x - y : String(x ?? '').localeCompare(String(y ?? ''), 'ko');
    return c * m || (b.seq - a.seq);
  });

  const nActive = ['wide', 'area', 'chain', 'score', 'from', 'to', 'result'].filter(k => filter[k]).length + (filter.norevisit ? 1 : 0);
  $('#filter-n').textContent = nActive || '';
  document.querySelectorAll('#thead th').forEach(th => {
    th.classList.remove('asc', 'desc');
    if (th.dataset.k === key) th.classList.add(dir);
  });

  const avg = rows.length ? rows.reduce((s, r) => s + r.score, 0) / rows.length : 0;
  const rate = rows.length ? Math.round(rows.filter(r => escaped(r.result)).length / rows.length * 100) : 0;
  $('#summary').innerHTML = `<b>${rows.length}</b>건 · 평균 만족도 <b>${avg.toFixed(2)}</b> · 탈출률 <b>${rate}%</b>`;

  if (!rows.length) {
    $('#tbody').innerHTML = `<tr><td colspan="10" class="empty">조건에 맞는 기록이 없어요</td></tr>`;
    return;
  }
  $('#tbody').innerHTML = rows.map(r => {
    const sc = r.score >= 9 ? 's-hi' : r.score < 6 ? 's-lo' : '';
    const rc = escaped(r.result) ? 'r-o' : 'r-x';
    return `<tr data-id="${esc(r.id)}" class="${r.revisit ? 'revisit' : ''}">
      <td class="num">${r.seq}</td><td title="${esc(r.theme)}">${esc(r.theme)}</td>
      <td>${esc(r.wide)}</td><td>${esc(r.area)}</td><td>${esc(r.chain)}</td><td>${esc(r.branch)}</td>
      <td class="num score ${sc}">${r.score}</td><td class="num">${esc(r.visited)}</td>
      <td class="${rc}">${esc(r.result)}</td><td class="review">${esc(r.review)}</td></tr>`;
  }).join('');
}
$('#tbody').addEventListener('click', e => {
  const tr = e.target.closest('tr[data-id]');
  if (tr) editRecord(tr.dataset.id);
});

// ---------- 설정 / 백업 ----------
function openSettings() {
  const n = store.unbackedCount();
  const at = store.getMeta().backupAt;
  $('#backup-info').textContent = (at ? `마지막 백업 ${new Date(at).toLocaleDateString('ko-KR')}. ` : '') +
    (n ? `백업 후 ${n}건이 추가됐어요. 브라우저 데이터를 지우면 사라지니 가끔 백업해 주세요.` : '모든 기록이 백업되어 있어요.');
  $('#modal').classList.remove('hidden');
}
function closeSettings() { $('#modal').classList.add('hidden'); }
$('#btn-settings').addEventListener('click', openSettings);
$('#btn-close').addEventListener('click', closeSettings);
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal') closeSettings(); });

async function shareOrDownload(text, name, type) {
  const file = new File([text], name, { type });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: name }); return true; }
    catch (e) { if (e.name === 'AbortError') return false; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return true;
}
const stamp = () => new Date().toISOString().slice(0, 10);
$('#btn-export-json').addEventListener('click', async () => {
  if (await shareOrDownload(store.toJSON(), `방탈출백업_${stamp()}.json`, 'application/json')) {
    store.markBackedUp();
    openSettings();
    toast('백업 파일을 저장했어요');
  }
});
$('#btn-export-csv').addEventListener('click', () =>
  shareOrDownload(store.toCSV(), `방탈출리스트_${stamp()}.csv`, 'text/csv'));
$('#btn-import').addEventListener('click', () => $('#file-import').click());
$('#file-import').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  if (!confirm('지금 기록을 백업 파일 내용으로 바꿀까요?')) return;
  try {
    const n = store.importJSON(await file.text());
    toast(`${n}건을 불러왔어요`);
    resetForm(); updateCount(); openSettings();
  } catch (err) { toast(err.message || '불러오기 실패'); }
});

// ---------- 시작 ----------
await store.init();
resetForm();
updateCount();
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js');

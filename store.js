// 데이터 모델 + 저장 (localStorage) + 백업
// 한 테마 = 한 행. result 는 방문마다 O/X 한 글자씩 (예: 'XO' = 1회차 실패, 2회차 성공).
// 순번(seq) = 그 테마를 처음 방문했을 때의 누적 방문 횟수. 총 방문 수 = result 글자 수의 합.
// (원본 엑셀 결번 16, 50, 80, 99, 102 = 2회 방문 테마들의 두 번째 방문 회차)
const KEY = 'room-escape:records:v1';
const META_KEY = 'room-escape:meta:v1';

// 엑셀 원본 컬럼 순서 (CSV 내보내기)
export const COLUMNS = [
  ['seq', '순번'], ['theme', '테마명'], ['wide', '광역'], ['area', '지역'],
  ['chain', '체인명'], ['branch', '매장명'], ['score', '만족도'],
  ['visited', '방문년월'], ['result', '탈출여부'], ['review', '한줄 후기'],
];
// 조회 화면 컬럼 순서
export const VIEW_COLUMNS = ['seq', 'theme', 'score', 'review', 'wide', 'area', 'chain', 'branch', 'visited', 'result']
  .map(k => COLUMNS.find(c => c[0] === k));

let records = [];

export async function init() {
  const raw = localStorage.getItem(KEY);
  if (raw) {
    try { records = migrate(JSON.parse(raw)); persist(); return; } catch { /* 손상 시 시드로 */ }
  }
  const res = await fetch('data/seed.json');
  records = await res.json();
  persist();
  setMeta({ backupCount: records.length });
}

// 이전 버전: 재방문을 별도 행(revisit: true)으로 저장했음 → 첫 방문 행의 result 에 합침
function migrate(list) {
  const out = [];
  for (const r of [...list].sort((a, b) => a.seq - b.seq)) {
    const first = r.revisit && out.find(o => norm(o.theme) === norm(r.theme) && norm(o.chain) === norm(r.chain));
    if (first) first.result += r.result || '';
    else { const { revisit, ...rest } = r; out.push(rest); }
  }
  return out;
}

function persist() { localStorage.setItem(KEY, JSON.stringify(records)); }

export const all = () => records;
export const visitCount = r => (r.result || '').length || 1;
export const totalVisits = () => records.reduce((s, r) => s + visitCount(r), 0);
export const nextSeq = () => totalVisits() + 1;
export const get = id => records.find(r => r.id === id);

const norm = s => (s || '').replace(/\s+/g, '').toLowerCase();
// 같은 테마(+ 같은 체인)의 기존 기록 → 재방문
export function findPrevious(theme, chain, exceptId) {
  if (!theme) return null;
  return records.find(r => r.id !== exceptId && norm(r.theme) === norm(theme)
    && (!chain || norm(r.chain) === norm(chain))) || null;
}

export function save(rec) {
  const i = records.findIndex(r => r.id === rec.id);
  if (i >= 0) records[i] = rec;
  else records.push({ ...rec, id: 'r' + Date.now().toString(36), seq: nextSeq(), createdAt: Date.now() });
  persist();
  return i >= 0 ? rec : records[records.length - 1];
}

export function remove(id) {
  records = records.filter(r => r.id !== id);
  persist();
}

// 자동완성용 고유값 목록
export function distinct(key, filter) {
  const set = new Set();
  for (const r of records) if (r[key] && (!filter || filter(r))) set.add(r[key]);
  return [...set].sort((a, b) => a.localeCompare(b, 'ko'));
}

// ---------- 설정/메타 ----------
export function getMeta() {
  try { return JSON.parse(localStorage.getItem(META_KEY)) || {}; } catch { return {}; }
}
export function setMeta(patch) {
  localStorage.setItem(META_KEY, JSON.stringify({ ...getMeta(), ...patch }));
}
// 백업 이후 변경 여부는 총 방문 수로 판단 (재방문은 행 수가 안 늘어남)
export const unbackedCount = () => Math.max(0, totalVisits() - (getMeta().backupVisits ?? getMeta().backupCount ?? 0));
export const markBackedUp = () => setMeta({ backupVisits: totalVisits(), backupAt: Date.now() });

// ---------- 백업 ----------
export function toJSON() {
  return JSON.stringify({ app: 'room-escape', version: 2, exportedAt: new Date().toISOString(), records }, null, 1);
}

export function importJSON(text) {
  const data = JSON.parse(text);
  const list = Array.isArray(data) ? data : data.records;
  if (!Array.isArray(list) || !list.every(r => r && typeof r.seq === 'number' && r.theme))
    throw new Error('형식이 올바르지 않은 백업 파일');
  records = migrate(list);
  persist();
  markBackedUp();
  return records.length;
}

export function toCSV() {
  const esc = v => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const head = COLUMNS.map(c => c[1]).join(',');
  const body = [...records].sort((a, b) => a.seq - b.seq).map(r => COLUMNS.map(([k]) => esc(r[k])).join(','));
  return '﻿' + [head, ...body].join('\r\n'); // BOM: 엑셀 한글 깨짐 방지
}

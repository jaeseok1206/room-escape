// 데이터 모델 + 저장 (localStorage) + 백업
// 순번(seq) = 누적 방문 횟수. 기존 결번(16, 50, 80, 99, 102)은 이전 테마 재방문 기록.
const KEY = 'room-escape:records:v1';
const META_KEY = 'room-escape:meta:v1';

export const COLUMNS = [
  ['seq', '순번'], ['theme', '테마명'], ['wide', '광역'], ['area', '지역'],
  ['chain', '체인명'], ['branch', '매장명'], ['score', '만족도'],
  ['visited', '방문년월'], ['result', '탈출여부'], ['review', '한줄 후기'],
];

let records = [];

export async function init() {
  const raw = localStorage.getItem(KEY);
  if (raw) {
    try { records = JSON.parse(raw); return; } catch { /* 손상 시 시드로 */ }
  }
  const res = await fetch('data/seed.json');
  records = await res.json();
  persist();
  setMeta({ backupCount: records.length });
}

function persist() { localStorage.setItem(KEY, JSON.stringify(records)); }

export const all = () => records;
export const nextSeq = () => records.reduce((m, r) => Math.max(m, r.seq), 0) + 1;
export const get = id => records.find(r => r.id === id);

const norm = s => (s || '').replace(/\s+/g, '').toLowerCase();
// 같은 테마 + 같은 체인의 이전 기록 (재방문 판단)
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
export const unbackedCount = () => Math.max(0, records.length - (getMeta().backupCount ?? 0));
export const markBackedUp = () => setMeta({ backupCount: records.length, backupAt: Date.now() });

// ---------- 백업 ----------
export function toJSON() {
  return JSON.stringify({ app: 'room-escape', version: 1, exportedAt: new Date().toISOString(), records }, null, 1);
}

export function importJSON(text) {
  const data = JSON.parse(text);
  const list = Array.isArray(data) ? data : data.records;
  if (!Array.isArray(list) || !list.every(r => r && typeof r.seq === 'number' && r.theme))
    throw new Error('형식이 올바르지 않은 백업 파일');
  records = list;
  persist();
  markBackedUp();
  return list.length;
}

export function toCSV() {
  const esc = v => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const head = COLUMNS.map(c => c[1]).concat('재방문').join(',');
  const body = [...records].sort((a, b) => a.seq - b.seq)
    .map(r => COLUMNS.map(([k]) => esc(r[k])).concat(r.revisit ? 'Y' : '').join(','));
  return '﻿' + [head, ...body].join('\r\n'); // BOM: 엑셀 한글 깨짐 방지
}

// 전국방탈출 테마 상세 캡처 → 테마/매장 정보 추출 (폰 안에서 글자 인식, 무료)
// Tesseract.js v5 고정 (data.lines 제공). 한국어 데이터(~10MB)는 첫 사용 때 받아 IndexedDB에 캐시된다.
//
// 화면 구조 (2026-12 기준):
//   상단바      ← 테마명 (가운데, 굵게)
//   포스터 이미지 (안의 장식 글자는 무시)
//   정보 1줄    ← 테마명(진한 글씨) + 장르(회색)
//   정보 2줄    ← "체인명 지점명" (회색)
//   별점 / 자물쇠 / 활동성 …
// 배경과 다른 색의 가로 띠(글자 줄)를 찾아 그 부분만 잘라 한 줄 인식(PSM 7)으로 읽는다.
const TESS_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.esm.min.js';

let workerPromise = null;
let onProgress = () => {};

function getWorker() {
  workerPromise ??= import(TESS_URL).then(({ createWorker }) =>
    createWorker('kor', 1, { logger: m => onProgress(m) }));
  workerPromise.catch(() => { workerPromise = null; });
  return workerPromise;
}

// ---------- 이미지 분석 ----------
function toGray(bmp) {
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  const { data } = ctx.getImageData(0, 0, c.width, c.height);
  const g = new Uint8Array(c.width * c.height);
  for (let i = 0, j = 0; j < g.length; i += 4, j++) g[j] = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114;
  return { g, W: c.width, H: c.height };
}

// 배경색과 다른 줄(글자 띠)과 배경 여백 찾기
function findBands({ g, W, H }) {
  const bg = g[Math.round(H * 0.08) * W + 8]; // 상단바 왼쪽 끝 = 배경색
  const isBg = new Array(H);
  for (let y = 0; y < H; y++) {
    let n = 0, tot = 0;
    for (let x = 0; x < W; x += 4, tot++) if (Math.abs(g[y * W + x] - bg) < 25) n++;
    isBg[y] = n / tot > 0.98;
  }
  const text = [], gaps = [];
  let s = null, gs = null;
  for (let y = 0; y <= H; y++) {
    const b = y < H ? isBg[y] : null;
    if (b === false && s === null) s = y;
    if (b !== false && s !== null) { text.push([s, y]); s = null; }
    if (b === true && gs === null) gs = y;
    if (b !== true && gs !== null) { gaps.push([gs, y]); gs = null; }
  }
  const minH = H * 0.008;
  const mid = t => (t[0] + t[1]) / 2;
  const title = text.filter(t => mid(t) > H * 0.04 && mid(t) < H * 0.12 && t[1] - t[0] > minH)
    .sort((a, b) => Math.abs(mid(a) - H * 0.07) - Math.abs(mid(b) - H * 0.07))[0];
  const posterEnd = gaps.find(([a, b]) => a > H * 0.15 && b - a > H * 0.02)?.[0];
  const info = posterEnd ? text.filter(t => t[0] >= posterEnd && t[1] - t[0] > minH).slice(0, 2) : [];
  return { bg, title, info };
}

// 한 줄을 잘라 배경과의 차이로 흑백화. keep = 가장 진한 글씨 대비 몇 % 이상만 남길지
// (정보 1줄: 진한 테마명만 남기고 회색 장르 제거)
function cropLine({ g, W }, bg, [y0, y1], x0r, x1r, keep) {
  const pad = 6, x0 = Math.round(W * x0r), x1 = Math.round(W * x1r);
  const top = Math.max(0, y0 - pad), h = y1 - y0 + pad * 2, w = x1 - x0;
  let maxD = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) maxD = Math.max(maxD, Math.abs(g[y * W + x] - bg));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const d = Math.abs((g[(top + y) * W + x0 + x] ?? bg) - bg);
    const v = d > maxD * keep ? 0 : 255;
    const i = (y * w + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// ---------- 글자 정리 ----------
const squash = s => (s || '').replace(/[\s|]/g, '').toLowerCase();
const clean = t => (t || '').replace(/[“”"'`‘’<>{}\[\]~_=|]/g, '').replace(/\s+/g, ' ').replace(/[\s?？…·.]+$/, '').trim();

// 기록에 없는 지역도 지점명에서 알아보기 위한 보조 목록 (지역 → 광역)
const EXTRA_AREAS = {
  강남: '서울', 홍대: '서울', 신촌: '서울', 건대: '서울', 대학로: '서울', 성수: '서울', 잠실: '서울', 신림: '서울',
  노원: '서울', 명동: '서울', 합정: '서울', 종로: '서울', 성신여대: '서울', 영등포: '서울', 구로: '서울', 왕십리: '서울',
  수유: '서울', 천호: '서울', 사당: '서울', 연남: '서울', 이대: '서울', 강북: '서울',
  동성로: '대구', 서면: '부산', 남포: '부산', 부산대: '부산', 해운대: '부산', 경성대: '부산',
  용봉: '광주', 충장로: '광주', 전남대: '광주', 둔산: '대전', 은행동: '대전', 궁동: '대전',
  부평: '인천', 구월: '인천', 수원역: '수원', 인계동: '수원', 신부: '천안', 일산: '경기', 분당: '경기', 부천: '경기',
};
const STORE_HINT = /(점|던전|호점|센터|본점|\d호)$/;

function placeFrom(records, chain, branch) {
  const same = records.find(r => r.chain === chain && r.branch && r.branch === branch);
  if (same) return { wide: same.wide, area: same.area };
  // 지점명 안의 지역 이름 (기록에 있는 지역 우선, 긴 이름 우선)
  const areaWide = new Map(Object.entries(EXTRA_AREAS));
  for (const r of records) if (r.area) areaWide.set(r.area, r.wide);
  const b = squash(branch);
  const hit = [...areaWide.keys()].sort((x, y) => y.length - x.length).find(a => b.includes(squash(a)));
  if (hit) return { wide: areaWide.get(hit), area: hit };
  // 그 체인이 한 지역에만 있으면 그 지역
  const places = [...new Set(records.filter(r => r.chain === chain).map(r => `${r.wide}|${r.area}`))];
  if (places.length === 1) { const [wide, area] = places[0].split('|'); return { wide, area }; }
  return { wide: '', area: '' };
}

function splitStore(text, records) {
  const s = clean(text);
  if (!s) return { chain: '', branch: '' };
  const chains = [...new Set(records.map(r => r.chain).filter(Boolean))].sort((a, b) => b.length - a.length);
  const known = chains.find(c => squash(s).startsWith(squash(c)));
  if (known) {
    // 원문에서 체인명 길이(공백 제외)만큼 건너뛴 나머지가 지점명
    let n = squash(known).length, i = 0;
    while (n > 0 && i < s.length) { if (!/[\s|]/.test(s[i])) n--; i++; }
    return { chain: known, branch: s.slice(i).trim() };
  }
  const words = s.split(' ');
  if (words.length > 1 && STORE_HINT.test(words.at(-1))) return { chain: words.slice(0, -1).join(' '), branch: words.at(-1) };
  return { chain: s, branch: '' };
}

async function readLine(worker, canvas) {
  const { data } = await worker.recognize(canvas);
  return { text: clean(data.text), conf: data.confidence };
}

// ---------- 메인 ----------
export async function extractFromCapture(file, records, progress) {
  onProgress = m => {
    if (m.status?.includes('language')) progress?.(`한국어 데이터 받는 중… ${Math.round((m.progress || 0) * 100)}%`);
    else if (m.status === 'recognizing text') progress?.('글자 읽는 중…');
  };
  progress?.('준비 중…');
  const [worker, bmp] = await Promise.all([getWorker(), createImageBitmap(file)]);
  const img = toGray(bmp);
  const { bg, title, info } = findBands(img);

  if (title && info.length >= 2) {
    await worker.setParameters({ tessedit_pageseg_mode: '7' }); // 한 줄
    const t = await readLine(worker, cropLine(img, bg, title, 0.15, 0.85, 0.5));
    const i1 = await readLine(worker, cropLine(img, bg, info[0], 0, 1, 0.75)); // 진한 테마명만
    const i2 = await readLine(worker, cropLine(img, bg, info[1], 0, 1, 0.25));

    // 상단바는 긴 이름이 잘릴 수 있으니, 정보 줄이 상단바 글자로 시작하면 더 긴 쪽 사용
    let theme = t.text || i1.text;
    if (i1.text && t.text && squash(i1.text).startsWith(squash(t.text).slice(0, 4)) && i1.text.length > t.text.length) theme = i1.text;
    if (!t.text || t.conf < 50) theme = i1.conf > t.conf ? i1.text : theme;

    const store = splitStore(i2.text, records);
    const place = placeFrom(records, store.chain, store.branch);
    const lines = [...new Set([t.text, i1.text, i2.text, ...i2.text.split(' ')].filter(s => s && s.length >= 2))];
    return { theme, ...store, ...place, lines };
  }

  // 레이아웃을 못 찾으면: 전체 인식 후 줄 목록만 돌려줌 (사용자가 칩으로 선택)
  await worker.setParameters({ tessedit_pageseg_mode: '3' });
  const { data } = await worker.recognize(fileCanvas(bmp));
  const lines = (data.lines || []).filter(l => l.confidence > 40).map(l => clean(l.text)).filter(t => t.length >= 2);
  return { theme: '', wide: '', area: '', chain: '', branch: '', lines: [...new Set(lines)].slice(0, 30) };
}

function fileCanvas(bmp) {
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  c.getContext('2d').drawImage(bmp, 0, 0);
  return c;
}

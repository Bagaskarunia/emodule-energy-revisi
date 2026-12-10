'use strict';

const moduleData = window.MODULE_DATA;
const $ = id => document.getElementById(id);
const storageKey = 'ckcm-progress-v2';
const teacherKey = 'ckcm-teacher-v1';
const clone = value => JSON.parse(JSON.stringify(value));
const pageInfo = number => moduleData.pages[number - 1];
const allowedFields = new Set(moduleData.pages.flatMap(page => page.fields.map(field => field.id)));
const emptyPage = () => ({ fields: {}, texts: [], strokes: [], done: false });
let state = { version: 2, moduleVersion: moduleData.version, student: { name: '', className: '', school: '' }, pages: {}, last: 1 };
let number = 1;
let selected = null;
let stroke = null;
let livePolyline = null;
let editing = false;
let saveTimer = null;
let notice = '';
const undoHistory = new Map();
const redoHistory = new Map();
let teacherReports = [];

function normalizePage(value) {
  if (!value || typeof value !== 'object') throw new Error('Data halaman tidak valid.');
  const result = emptyPage();
  result.done = value.done === true;
  for (const [key, text] of Object.entries(value.fields || {})) {
    if (allowedFields.has(key) && typeof text === 'string') result.fields[key] = text.slice(0, 12000);
  }
  for (const text of (Array.isArray(value.texts) ? value.texts : []).slice(0, 100)) {
    if (![text.x, text.y].every(Number.isFinite)) continue;
    result.texts.push({ x: Math.max(0, Math.min(92, text.x)), y: Math.max(0, Math.min(96, text.y)),
      w: Math.max(5, Math.min(100 - text.x, Number(text.w) || 30)),
      h: Math.max(2, Math.min(100 - text.y, Number(text.h) || 6)), value: String(text.value || '').slice(0, 12000) });
  }
  for (const item of (Array.isArray(value.strokes) ? value.strokes : []).slice(0, 2000)) {
    if (!/^#[0-9a-f]{6}$/i.test(item.color || '')) continue;
    if (item.mark && [item.x, item.y].every(Number.isFinite)) {
      result.strokes.push({ mark: true, x: Math.max(0, Math.min(1000, item.x)), y: Math.max(0, Math.min(1415, item.y)), color: item.color });
    } else if (Array.isArray(item.points)) {
      const points = item.points.slice(0, 10000).filter(point => Array.isArray(point) && point.length === 2 && point.every(Number.isFinite));
      if (points.length) result.strokes.push({ points: points.map(([x, y]) => [Math.max(0, Math.min(1000, x)), Math.max(0, Math.min(1415, y))]), color: item.color });
    }
  }
  return result;
}

function normalizeState(value) {
  if (!value || value.version !== 2 || !value.pages || typeof value.pages !== 'object') throw new Error('Cadangan bukan dari versi modul ini.');
  const result = { version: 2, moduleVersion: moduleData.version, student: {
    name: String(value.student?.name || '').slice(0, 150), className: String(value.student?.className || '').slice(0, 80),
    school: String(value.student?.school || '').slice(0, 200) }, pages: {}, last: 1 };
  for (const [key, page] of Object.entries(value.pages)) {
    if (/^\d+$/.test(key) && +key >= 1 && +key <= moduleData.total) result.pages[key] = normalizePage(page);
  }
  result.last = Math.max(1, Math.min(moduleData.total, Number(value.last) || 1));
  if (value.legacy?.pages) result.legacy = normalizeLegacy(value.legacy);
  if (Number.isFinite(Date.parse(value.updatedAt || ''))) result.updatedAt = new Date(value.updatedAt).toISOString();
  return result;
}

function normalizeLegacy(value) {
  if (!value?.pages || typeof value.pages !== 'object' || Array.isArray(value.pages)) throw new Error('Cadangan lama tidak valid.');
  const pages = {};
  for (const [key, entry] of Object.entries(value.pages)) {
    if (/^\d+$/.test(key) && +key >= 1 && +key <= 46) pages[key] = normalizePage(entry);
  }
  return { pages, last: Math.max(1, Math.min(46, Number(value.last) || 1)) };
}

try {
  const saved = localStorage.getItem(storageKey);
  if (saved) state = normalizeState(JSON.parse(saved));
  else {
    const previous = localStorage.getItem('ckcm-progress-v1');
    if (previous) {
      state.legacy = normalizeLegacy(JSON.parse(previous));
      state.last = moduleData.legacyMap[state.legacy.last] || 1;
      notice = 'Jawaban versi sebelumnya tersedia pada bagian Jawaban dari versi modul sebelumnya dan ikut disertakan dalam laporan.';
    }
  }
} catch { notice = 'Penyimpanan sebelumnya tidak dapat dibaca. Jika memiliki cadangan, gunakan Pulihkan cadangan.'; }
number = state.last;
try {
  const savedReports = JSON.parse(localStorage.getItem(teacherKey) || '[]');
  if (Array.isArray(savedReports)) teacherReports = savedReports.map(normalizeState).slice(0, 500);
} catch { teacherReports = []; }

function data() { return state.pages[number] || (state.pages[number] = emptyPage()); }
function message(text, error = false) {
  for (const id of ['status', 'global-status']) { $(id).textContent = text; $(id).style.color = error ? '#a02a20' : '#165a40'; }
}
function save() {
  clearTimeout(saveTimer);
  state.last = number;
  state.updatedAt = new Date().toISOString();
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
    window.CKCMCloud?.queue(state);
    message('✓ Tersimpan di perangkat ini pukul ' + new Date().toLocaleTimeString('id-ID'));
    return true;
  } catch { message('Belum tersimpan pada perangkat. Segera unduh laporan atau cadangan progres.', true); return false; }
}
function delayedSave() { message('Menyimpan jawaban…'); clearTimeout(saveTimer); saveTimer = setTimeout(save, 250); }
function showView(id) { for (const view of ['home', 'reader', 'teacher']) $(view).hidden = view !== id; }
function home() {
  save(); showView('home');
  const count = Object.values(state.pages).filter(page => page.done).length;
  $('summary').textContent = `${count} dari ${moduleData.total} halaman ditandai selesai`;
  $('progress').value = count;
  $('topics').replaceChildren();
  for (const [title, first, last] of moduleData.sections) {
    const button = document.createElement('button');
    const heading = document.createElement('h3'); heading.textContent = title;
    const caption = document.createElement('small'); caption.textContent = `Halaman ${first}–${last}`;
    button.append(heading, caption); button.onclick = () => openPage(first); $('topics').append(button);
  }
  $('legacy-info').hidden = !state.legacy;
  if (state.legacy) $('legacy-summary').textContent = 'Catatan dan goresan lama disimpan sebagai arsip dengan nomor halaman versi sebelumnya. Catatan tersebut dapat dibaca pada laporan jawaban.';
  if (notice) { message(notice); notice = ''; }
  window.scrollTo(0, 0);
}
function snapshot() {
  const history = undoHistory.get(number) || [];
  history.push(clone(data())); if (history.length > 50) history.shift();
  undoHistory.set(number, history); redoHistory.set(number, []); updateUndo();
}
function updateUndo() { $('undo').disabled = !(undoHistory.get(number)?.length); $('redo').disabled = !(redoHistory.get(number)?.length); }
function historyStep(from, to) {
  const list = from.get(number) || [];
  if (!list.length) { message('Tidak ada tindakan yang dapat dibatalkan pada halaman ini.'); return; }
  const target = to.get(number) || []; target.push(clone(data())); to.set(number, target);
  state.pages[number] = list.pop(); selected = null; save(); renderAnswers(); updateUndo();
}
function openPage(value) {
  save(); number = Math.max(1, Math.min(moduleData.total, Number(value) || 1)); selected = null;
  showView('reader'); $('title').textContent = pageInfo(number).title;
  $('jump').value = number; $('page').src = `assets/revisi/${number}.jpg`;
  $('page').alt = `Halaman ${number} dari ${moduleData.total} modul Usaha dan Energi`;
  $('load-error').hidden = true;
  $('count').textContent = `Halaman ${number} dari ${moduleData.total}`;
  for (const id of ['prev', 'prev-top']) $(id).disabled = number === 1;
  for (const id of ['next', 'next-top']) $(id).disabled = number === moduleData.total;
  renderAnswers(); save(); window.scrollTo(0, 0);
}

function makeStroke(item) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', item.mark ? 'circle' : 'polyline');
  const attributes = item.mark ? { cx: item.x, cy: item.y, r: 16 } : { points: item.points.map(point => point.join(',')).join(' ') };
  for (const [key, value] of Object.entries({ ...attributes, fill: 'none', stroke: item.color, 'stroke-width': 3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) element.setAttribute(key, value);
  return element;
}
function renderAnswers() {
  $('texts').replaceChildren(); $('ink').replaceChildren(); editing = false;
  const current = data();
  function textarea(label, position, value, identifier, setter) {
    const element = document.createElement('textarea'); element.className = 'answer';
    element.setAttribute('aria-label', label); element.maxLength = 12000; element.value = value;
    Object.assign(element.style, { left: position.x + '%', top: position.y + '%', width: position.w + '%', height: position.h + '%' });
    let started = false;
    element.addEventListener('focus', () => { selected = identifier; started = false; });
    element.addEventListener('input', () => {
      if (!started) { snapshot(); started = true; }
      setter(element.value); delayedSave();
    });
    element.addEventListener('blur', () => { started = false; save(); });
    $('texts').append(element);
    return element;
  }
  for (const field of pageInfo(number).fields) textarea(field.label, field, current.fields[field.id] || '', { type: 'field', id: field.id }, value => { current.fields[field.id] = value; });
  current.texts.forEach((text, index) => textarea(`Catatan ${index + 1} halaman ${number}`, text, text.value, { type: 'text', index }, value => { text.value = value; }));
  current.strokes.forEach(item => $('ink').append(makeStroke(item)));
  $('done').textContent = current.done ? '✓ Selesai dipelajari' : 'Tandai selesai';
  setMode(); updateUndo();
}
function setMode() {
  const mode = $('tool').value;
  $('ink').style.pointerEvents = mode === 'read' ? 'none' : 'auto';
  $('ink').style.cursor = mode === 'text' ? 'text' : 'crosshair';
}
function pointerPosition(event) {
  const bounds = $('ink').getBoundingClientRect();
  return [Math.max(0, Math.min(1000, (event.clientX - bounds.left) / bounds.width * 1000)), Math.max(0, Math.min(1415, (event.clientY - bounds.top) / bounds.height * 1415))];
}
$('ink').addEventListener('pointerdown', event => {
  const mode = $('tool').value; if (mode === 'read') return;
  const [x, y] = pointerPosition(event); snapshot();
  if (mode === 'text') {
    const note = { x: Math.min(75, x / 10), y: Math.min(92, y / 14.15), w: 24, h: 6, value: '' };
    data().texts.push(note); $('tool').value = 'read'; renderAnswers(); $('texts').lastChild.focus(); save();
  } else if (mode === 'mark') {
    data().strokes.push({ mark: true, x, y, color: $('color').value }); renderAnswers(); save();
  } else {
    event.preventDefault(); stroke = { points: [[x, y]], color: $('color').value };
    data().strokes.push(stroke); livePolyline = makeStroke(stroke); $('ink').append(livePolyline); $('ink').setPointerCapture(event.pointerId);
  }
});
$('ink').addEventListener('pointermove', event => {
  if (!stroke) return;
  stroke.points.push(pointerPosition(event)); livePolyline.setAttribute('points', stroke.points.map(point => point.join(',')).join(' '));
});
function endStroke() { if (stroke) { stroke = null; livePolyline = null; save(); } }
$('ink').addEventListener('pointerup', endStroke); $('ink').addEventListener('pointercancel', endStroke);

function erase() {
  if (!selected) { message('Klik kotak jawaban atau catatan yang ingin dihapus terlebih dahulu.'); return; }
  snapshot();
  if (selected.type === 'field') data().fields[selected.id] = '';
  else data().texts.splice(selected.index, 1);
  selected = null; save(); renderAnswers();
}
function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob); const anchor = document.createElement('a');
  anchor.href = url; anchor.download = filename; document.body.append(anchor); anchor.click(); anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function safeFilename(name) { return String(name || 'siswa').replace(/[^\p{L}\p{N}_-]/gu, '-').slice(0, 90); }
function backup() {
  save(); downloadBlob(new Blob([JSON.stringify(state)], { type: 'application/json' }), `Cadangan-CKCM-${safeFilename(state.student.name)}.ckcm`);
  message('Cadangan diunduh. Gunakan Pulihkan cadangan dan pilih berkas .ckcm tersebut untuk melanjutkan.');
}
async function readFile(file) {
  if (!file || file.size > 15000000) throw new Error('Pilih berkas laporan atau cadangan dengan ukuran paling besar 15 MB.');
  const text = await file.text();
  if (/^\s*</.test(text)) {
    const documentReport = new DOMParser().parseFromString(text, 'text/html');
    const dataNode = documentReport.getElementById('ckcm-data');
    if (!dataNode) throw new Error('Laporan tidak memiliki data jawaban CKCM.');
    return JSON.parse(dataNode.textContent);
  }
  return JSON.parse(text);
}
async function restore(file) {
  try {
    const incoming = await readFile(file);
    let replacement;
    if (incoming.version === 2) replacement = normalizeState(incoming);
    else { replacement = clone(state); replacement.legacy = normalizeLegacy(incoming); replacement.last = moduleData.legacyMap[replacement.legacy.last] || 1; }
    if (!confirm('Pulihkan cadangan yang dipilih? Jawaban pada versi yang dipulihkan akan menggantikan jawaban aktif.')) return;
    state = replacement; number = state.last; undoHistory.clear(); redoHistory.clear(); fillIdentity(); save(); home();
    message('Cadangan berhasil dipulihkan. Buka bagian modul untuk melanjutkan jawaban.');
  } catch (error) { message('Cadangan gagal dipulihkan. ' + error.message, true); }
  finally { $('restore-file').value = ''; }
}

function escapeHTML(value) { return String(value).replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character])); }
function svgMarkup(strokes) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 1000 1415'); svg.setAttribute('style', 'width:100%;max-height:500px;border:1px solid #ccc');
  strokes.forEach(item => svg.append(makeStroke(item))); return svg.outerHTML;
}
function answerSections(report) {
  const blocks = [];
  for (const page of moduleData.pages) {
    const entry = report.pages[page.number]; if (!entry) continue;
    const answers = page.fields.filter(field => entry.fields[field.id]?.trim());
    const notes = entry.texts.filter(text => text.value.trim());
    if (!answers.length && !notes.length && !entry.strokes.length) continue;
    let content = `<section><h2>Halaman ${page.number} — ${escapeHTML(page.title)}</h2>`;
    for (const field of answers) content += `<h3>${escapeHTML(field.label)}</h3><p class="answer-text">${escapeHTML(entry.fields[field.id])}</p>`;
    for (const text of notes) content += `<h3>Catatan tambahan</h3><p class="answer-text">${escapeHTML(text.value)}</p>`;
    if (entry.strokes.length) content += '<h3>Goresan pada koordinat halaman modul</h3><p>Bandingkan goresan ini dengan halaman PDF yang sama.</p>' + svgMarkup(entry.strokes);
    blocks.push(content + '</section>');
  }
  if (report.legacy) for (const [page, entry] of Object.entries(report.legacy.pages)) {
    if (!entry.texts.some(text => text.value.trim()) && !entry.strokes.length) continue;
    let content = `<section><h2>Arsip jawaban versi sebelumnya — halaman ${page}</h2>`;
    for (const text of entry.texts) content += `<p class="answer-text">${escapeHTML(text.value)}</p>`;
    if (entry.strokes.length) content += svgMarkup(entry.strokes);
    blocks.push(content + '</section>');
  }
  return blocks.join('') || '<p>Belum ada jawaban yang diisi.</p>';
}
function reportHTML(report) {
  const payload = JSON.stringify(report).replace(/</g, '\\u003c');
  return `<!doctype html><html lang="id"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Laporan Jawaban CKCM</title><style>body{font:16px/1.6 Arial,sans-serif;max-width:850px;margin:32px auto;padding:24px;color:#16384b}h1{font-size:27px}h2{font-size:21px;margin-top:30px}h3{font-size:16px}section{border-top:1px solid #bbb;margin-top:24px}.answer-text{white-space:pre-wrap;overflow-wrap:anywhere;padding:12px;background:#f3f8fb}button{padding:12px;font:inherit}@media print{button{display:none}body{margin:0;padding:0}.answer-text{background:white}h2,h3{break-after:avoid}}</style><h1>Laporan Jawaban Usaha dan Energi</h1><p>Nama ${escapeHTML(report.student.name)}<br>Kelas ${escapeHTML(report.student.className)}<br>Sekolah ${escapeHTML(report.student.school)}<br>Waktu laporan ${escapeHTML(new Date(report.updatedAt || Date.now()).toLocaleString('id-ID'))}</p><button onclick="window.print()">Cetak / Simpan sebagai PDF</button>${answerSections(report)}<script type="application/json" id="ckcm-data">${payload}</script></html>`;
}
let fullExportRunning = false;

function fullModulePage(page, entry, background) {
  const current = entry || emptyPage();
  const answers = page.fields.map(field => ({ ...field, value: current.fields[field.id] || '', label: field.label }));
  const notes = current.texts.map((text, index) => ({ ...text, label: `Catatan ${index + 1}` }));
  const boxes = [...answers, ...notes].filter(item => item.value.trim()).map(item =>
    `<div class="module-answer" data-page="${page.number}" data-label="${escapeHTML(item.label)}" style="left:${item.x}%;top:${item.y}%;width:${item.w}%;height:${item.h}%">${escapeHTML(item.value)}</div>`).join('');
  const strokes = current.strokes.map(item => makeStroke(item).outerHTML).join('');
  return `<section class="module-page" aria-label="Halaman ${page.number}"><img class="module-background" src="${background}" alt="${escapeHTML(page.title)}">${boxes}<svg class="module-ink" viewBox="0 0 1000 1415" preserveAspectRatio="none" aria-label="Anotasi halaman ${page.number}">${strokes}</svg></section>`;
}

function fullModuleHTML(report, backgrounds) {
  if (backgrounds.length !== moduleData.pages.length || backgrounds.some(value => !value)) throw new Error('Seluruh halaman modul harus tersedia sebelum diunduh.');
  const payload = JSON.stringify(report).replace(/</g, '\\u003c');
  const identity = `<p>Nama ${escapeHTML(report.student.name)}<br>Kelas ${escapeHTML(report.student.className)}<br>Sekolah ${escapeHTML(report.student.school)}</p>`;
  const pages = moduleData.pages.map((page, index) => fullModulePage(page, report.pages[page.number], backgrounds[index])).join('');
  const legacy = report.legacy ? `<div class="legacy-answers"><h2>Arsip jawaban versi sebelumnya</h2>${answerSections({ pages: {}, legacy: report.legacy })}</div>` : '';
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Modul Lengkap dan Semua Jawaban CKCM</title><style>
*{box-sizing:border-box}body{margin:0;background:#e8ece8;color:#173b36;font:16px/1.5 Arial,sans-serif}.report-header{max-width:900px;margin:24px auto;padding:24px;background:white}.report-header h1{font-size:25px}.report-header button{padding:12px 18px;font:inherit;cursor:pointer}.module-page{position:relative;width:210mm;height:297mm;overflow:hidden;background:white;margin:16px auto;break-after:page;page-break-after:always}.module-background{position:absolute;inset:0;width:100%;height:100%;object-fit:fill}.module-answer{position:absolute;z-index:2;background:#fffef3;color:#124398;white-space:pre-wrap;overflow-wrap:anywhere;font:14px/1.25 Arial,sans-serif;padding:3px;overflow:hidden;border:1px solid #74acc0}.module-ink{position:absolute;inset:0;width:100%;height:100%;z-index:3;pointer-events:none}.overflow-answers,.legacy-answers{width:210mm;margin:16px auto;padding:18mm;background:white;overflow-wrap:anywhere}.overflow-answers p,.legacy-answers p{white-space:pre-wrap}.overflow-answers:empty{display:none}.overflow-answers section{break-inside:avoid}.legacy-answers svg{max-width:100%}@page{size:A4;margin:0}@media print{body{background:white}.report-header{width:210mm;height:297mm;margin:0;padding:24mm;break-after:page;page-break-after:always}.report-header button,.report-help{display:none}.module-page{margin:0;box-shadow:none;-webkit-print-color-adjust:exact;print-color-adjust:exact}.overflow-answers,.legacy-answers{margin:0}.module-page:last-child{break-after:auto;page-break-after:auto}}
</style></head><body><header class="report-header"><h1>Modul Lengkap dan Semua Jawaban</h1>${identity}<p>${moduleData.total} halaman modul beserta jawaban, catatan, coretan, dan pilihan yang dilingkari.</p><p class="report-help">Berkas ini dapat dibuka tanpa internet. Pilih Cetak / Simpan PDF untuk menyimpan seluruh modul dalam satu PDF. Jika browser menambahkan margin, pilih ukuran A4 dan margin Tidak ada.</p><button onclick="window.print()">Cetak / Simpan PDF</button></header><main>${pages}</main><div id="overflow-answers" class="overflow-answers"></div>${legacy}<script type="application/json" id="ckcm-data">${payload}</script><script>
function fitAnswers(){const extra=document.getElementById('overflow-answers');extra.replaceChildren();for(const box of document.querySelectorAll('.module-answer')){let size=14;box.style.fontSize=size+'px';while((box.scrollHeight>box.clientHeight||box.scrollWidth>box.clientWidth)&&size>9){size-=.5;box.style.fontSize=size+'px'}if(box.scrollHeight>box.clientHeight||box.scrollWidth>box.clientWidth){if(!extra.children.length){const title=document.createElement('h2');title.textContent='Lanjutan jawaban panjang';extra.append(title)}const section=document.createElement('section');const heading=document.createElement('h3');heading.textContent='Halaman '+box.dataset.page+' — '+box.dataset.label;const text=document.createElement('p');text.textContent=box.textContent;section.append(heading,text);extra.append(section)}}}window.addEventListener('load',fitAnswers);window.addEventListener('beforeprint',fitAnswers);
</script></body></html>`;
}

async function readModuleBackground(page) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30000);
  let blob;
  try {
    const response = await fetch(`assets/revisi/${page.number}.jpg`, { signal: controller.signal });
    if (!response.ok) throw new Error(`Halaman ${page.number} belum berhasil dimuat.`);
    blob = await response.blob();
  } finally {
    clearTimeout(timeout);
  }
  if (!blob.type.startsWith('image/')) throw new Error(`Berkas halaman ${page.number} bukan gambar yang valid.`);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error(`Halaman ${page.number} belum berhasil dibaca.`));
    reader.readAsDataURL(blob);
  });
}

async function exportFullModule(print = false) {
  if (fullExportRunning) return;
  save();
  if (!state.student.name.trim() || !state.student.className.trim() || !state.student.school.trim()) {
    home(); $('student-name').focus(); message('Lengkapi nama, kelas, dan sekolah sebelum mengunduh modul lengkap.', true); return;
  }
  const report = clone(state);
  const printWindow = print ? window.open('', '_blank') : null;
  if (print && !printWindow) { message('Izinkan jendela laporan atau gunakan Unduh Semua Jawaban.', true); return; }
  if (printWindow) printWindow.document.body.textContent = 'Menyiapkan seluruh halaman modul dan jawaban. Mohon tunggu.';
  fullExportRunning = true;
  const controls = ['report-home', 'report-reader', 'legacy-report', 'print-report'].map($);
  controls.forEach(button => { button.disabled = true; });
  try {
    const backgrounds = [];
    for (let first = 0; first < moduleData.pages.length; first += 4) {
      const batch = moduleData.pages.slice(first, first + 4);
      backgrounds.push(...await Promise.all(batch.map(readModuleBackground)));
      message(`Menyiapkan modul lengkap: ${backgrounds.length} dari ${moduleData.total} halaman.`);
    }
    const html = fullModuleHTML(report, backgrounds);
    if (printWindow && !printWindow.closed) {
      printWindow.document.open(); printWindow.document.write(html); printWindow.document.close();
      message('Seluruh modul dan jawaban sudah dibuka. Pilih Cetak / Simpan PDF pada laporan.');
    } else {
      downloadBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), `Modul-Lengkap-Jawaban-${safeFilename(report.student.name)}.html`);
      message('Modul lengkap beserta seluruh jawaban diunduh dalam satu berkas. Buka berkas lalu pilih Cetak / Simpan PDF.');
    }
  } catch (error) {
    if (printWindow && !printWindow.closed) printWindow.document.body.textContent = 'Modul belum berhasil disiapkan. Kembali ke modul dan coba lagi setelah koneksi tersedia.';
    message(`${error.message} Unduhan modul lengkap belum dibuat. Periksa koneksi lalu coba lagi.`, true);
  } finally {
    fullExportRunning = false;
    controls.forEach(button => { button.disabled = false; });
  }
}

function exportReport(print = false) {
  save();
  if (!state.student.name.trim() || !state.student.className.trim() || !state.student.school.trim()) {
    home(); $('student-name').focus(); message('Lengkapi nama, kelas, dan sekolah sebelum mengunduh laporan.', true); return;
  }
  const html = reportHTML(state);
  if (print) {
    const target = window.open('', '_blank');
    if (!target) { message('Izinkan jendela laporan dibuka atau pilih Unduh laporan jawaban.', true); return; }
    target.document.write(html); target.document.close();
    message('Laporan dibuka. Tekan Cetak pada laporan lalu pilih Simpan sebagai PDF.');
  } else {
    downloadBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), `Laporan-CKCM-${safeFilename(state.student.name)}.html`);
    message('Laporan jawaban diunduh. Serahkan berkas HTML ini melalui saluran pengumpulan yang ditentukan guru.');
  }
}

function fillIdentity() {
  $('student-name').value = state.student.name; $('student-class').value = state.student.className; $('student-school').value = state.student.school;
}
function showTeacher() {
  save(); showView('teacher'); $('teacher-list').replaceChildren(); $('teacher-detail').replaceChildren();
  $('teacher-status').textContent = `${teacherReports.length} laporan tersimpan pada perangkat guru.`;
  teacherReports.forEach((report, index) => {
    const button = document.createElement('button'); button.className = 'student-report';
    button.textContent = `${report.student.name || 'Tanpa nama'} — ${report.student.className} — ${report.student.school}`;
    button.onclick = () => {
      $('teacher-detail').replaceChildren();
      const heading = document.createElement('h2'); heading.textContent = `Jawaban ${report.student.name}`;
      const container = document.createElement('div'); container.innerHTML = answerSections(report);
      const download = document.createElement('button'); download.textContent = 'Unduh laporan siswa ini';
      download.onclick = () => downloadBlob(new Blob([reportHTML(report)], { type: 'text/html' }), `Laporan-${safeFilename(report.student.name)}.html`);
      $('teacher-detail').append(heading, download, container);
    };
    $('teacher-list').append(button);
  });
  window.scrollTo(0, 0);
}
async function importReports(files) {
  let count = 0; const errors = [];
  for (const file of Array.from(files).slice(0, 500)) {
    try {
      const report = normalizeState(await readFile(file));
      if (!report.student.name.trim()) throw new Error('Identitas siswa belum diisi.');
      const identity = value => [value.student.name, value.student.className, value.student.school].join('\n');
      const existing = teacherReports.findIndex(value => identity(value) === identity(report));
      if (existing >= 0) {
        const currentTime = Date.parse(teacherReports[existing].updatedAt || '') || 0;
        const nextTime = Date.parse(report.updatedAt || '') || 0;
        if (nextTime >= currentTime) teacherReports[existing] = { ...report, updatedAt: report.updatedAt };
      } else teacherReports.push({ ...report, updatedAt: report.updatedAt });
      count++;
    } catch (error) { errors.push(`${file.name}: ${error.message}`); }
  }
  let persisted = true;
  try { localStorage.setItem(teacherKey, JSON.stringify(teacherReports)); } catch { persisted = false; }
  showTeacher(); $('teacher-status').textContent = `${count} laporan berhasil diimpor. ${persisted ? 'Rekap tersimpan pada perangkat guru.' : 'Rekap belum tersimpan. Segera unduh CSV sebelum menutup halaman.'}${errors.length ? ' ' + errors.join(' ') : ''}`;
  $('report-files').value = '';
}
function exportTeacherCSV() {
  if (!teacherReports.length) { $('teacher-status').textContent = 'Impor laporan siswa terlebih dahulu.'; return; }
  const rows = [['Nama', 'Kelas', 'Sekolah', 'Halaman', 'Indikator atau isian', 'Jawaban', 'Waktu laporan']];
  for (const report of teacherReports) {
    for (const page of moduleData.pages) {
      const entry = report.pages[page.number]; if (!entry) continue;
      for (const field of page.fields) if (entry.fields[field.id]?.trim()) rows.push([report.student.name, report.student.className, report.student.school, page.number, field.label, entry.fields[field.id], report.updatedAt || '']);
      for (const note of entry.texts) if (note.value.trim()) rows.push([report.student.name, report.student.className, report.student.school, page.number, 'Catatan tambahan', note.value, report.updatedAt || '']);
    }
  }
  const cell = value => { let text = String(value); if (/^[=+\-@]/.test(text)) text = "'" + text; return '"' + text.replace(/"/g, '""') + '"'; };
  downloadBlob(new Blob(['\ufeff' + rows.map(row => row.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' }), 'Rekap-Jawaban-CKCM.csv');
}

for (const id of ['home-button', 'reader-home', 'teacher-home']) $(id).onclick = home;
$('help-button').onclick = () => $('help').showModal(); $('help-close').onclick = () => $('help').close();
$('teacher-button').onclick = showTeacher; $('resume').onclick = () => openPage(number);
for (const id of ['prev', 'prev-top']) $(id).onclick = () => openPage(number - 1);
for (const id of ['next', 'next-top']) $(id).onclick = () => openPage(number + 1);
$('jump').onchange = () => openPage($('jump').value);
$('tool').onchange = setMode;
$('undo').onclick = () => historyStep(undoHistory, redoHistory); $('redo').onclick = () => historyStep(redoHistory, undoHistory);
$('erase').onclick = erase;
$('clear').onclick = () => {
  if (!confirm('Kosongkan seluruh jawaban, catatan, dan goresan pada halaman aktif?')) return;
  snapshot(); const done = data().done; state.pages[number] = emptyPage(); data().done = done; selected = null; save(); renderAnswers();
};
$('done').onclick = () => { snapshot(); data().done = !data().done; save(); renderAnswers(); };
for (const id of ['report-home', 'report-reader', 'legacy-report']) $(id).onclick = () => exportFullModule();
$('print-report').onclick = () => exportFullModule(true);
$('backup-home').onclick = backup; $('restore-home').onclick = () => $('restore-file').click();
$('restore-file').onchange = () => { if ($('restore-file').files[0]) restore($('restore-file').files[0]); };
$('import-reports').onclick = () => $('report-files').click();
$('report-files').onchange = () => importReports($('report-files').files); $('teacher-csv').onclick = exportTeacherCSV;
$('page').onerror = () => { $('load-error').hidden = false; };
for (const [id, key] of [['student-name', 'name'], ['student-class', 'className'], ['student-school', 'school']]) $(id).oninput = () => { state.student[key] = $(id).value; delayedSave(); };
for (let i = 1; i <= moduleData.total; i++) { const option = document.createElement('option'); option.value = i; option.textContent = i; $('jump').append(option); }
for (const [key, label] of [['lkpd1a', 'LKPD 1'], ['lkpd2a', 'LKPD 2'], ['hots4', 'C4 Analisis'], ['hots5', 'C5 Evaluasi'], ['hots6', 'C6 Merancang'], ['rubrik', 'Rubrik dan refleksi']]) {
  const button = document.createElement('button'); button.textContent = label; button.onclick = () => openPage(moduleData.addedMap[key]); $('learning-links').append(button);
}
document.addEventListener('keydown', event => {
  if ($('reader').hidden || /INPUT|TEXTAREA|SELECT/.test(event.target.tagName) || $('help').open) return;
  if (event.key === 'ArrowRight') openPage(number + 1); if (event.key === 'ArrowLeft') openPage(number - 1);
});
window.addEventListener('pagehide', save);
document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });
fillIdentity(); home();

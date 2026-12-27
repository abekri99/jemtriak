// Items copied from the paper sheet: name|unit|qty parts|expiry|unit price|note
const sheet = `Alfacalcidol 0.25mcg|strip|10|2028-04|0|
Piperacillin & Tazobactam inj 4.5g|vial|4,6|2028-08|0|
Magnesium sulphate inj 50%|amp|10|2027-11|0|
Epotin inj|vial|16|2027-05|12|
Caspofungin acetate 50mg inj|vial|3|2027-05|0|
Suxamethonium chloride inj 100mg/2ml|amp|4|2027-02|0|
Mixtard|vial|7|2028-10|0|
Biosulin (N)|vial|3|2027-09|0|
Biosulin (R) / Hepatitis B immunoglobulin inj|vial|2|2029-05|0|
Amphotericin B inj|vial|7,1|2028-02|0|
Anti-D immunoglobulin inj|vial|2|2028-08|0|
Actrapid inj|vial|3|2027-02|0|
Vincristine sulphate inj 1mg|vial|6|2027-06|0|
Hepatitis B vaccine|vial|5|2027-11|0|
Ifosfamide inj|vial|4|2028-02|0|
Acetylcysteine inj|amp|3|2028-11|1000|
Olanzapine tablet 5mg|strip|10||0|
Sodium valproate 200mg|strip|6,20|2027-11|0|
Electrodes|pcs|38,51|2027-03|0|
Ketamine hydrochloride inj|vial|2|2027-06|0|
Cabergoline 0.5mg|strip|2,1|2027-12|0|
Testosterone enanthate|amp|3|2031-02|0|
Amikacin sulphate inj 500mg/2ml|vial|11,3|2028-01|0|
Baclofen 10mg|strip|4,3|2027-05|0|
L-Asparaginase 1000 IU inj|vial|1|2027-01|0|
Sodium chloride 3% inj (NS)|bag|3,4|2028-07|0|
Vaseline gauze 10cm x 10cm|pcs|3|2027-02|0|
Peglec|pcs|5|2028-12|0|
Aciclovir eye ointment|tube|7|2027-05|0|
Pregabalin 75mg|strip|37|2027-10|0|`;
const seed = () => ({
  items: sheet.split('\n').map((r, i) => {
    const [name, unit, q, exp, price, note] = r.split('|');
    return { id: i + 1, name, unit, parts: q.split(',').map(Number), exp, price: +price, low: 3, note };
  }),
  trades: [], log: [], nextId: 31
});

const need = (ok, msg) => { if (!ok) throw new Error(msg); };
const log = (name, text) => db.log.push({ at: new Date().toISOString(), name, text });
const find = id => { const i = db.items.find(x => x.id === +id); need(i, 'Medicine not found'); return i; };
const whole = n => Number.isInteger(+n) && +n >= 0;

const actions = {
  adjust(d) {
    const i = find(d.id), old = total(i), n = +d.qty;
    need(Number.isInteger(n) && n > 0, 'Quantity must be 1 or more');
    need(d.sign > 0 || n <= old, `Only ${old} in stock`);
    i.parts.push(d.sign * n);
    log(i.name, `Quantity ${d.sign > 0 ? '+' : '-'}${n}, total ${old} → ${total(i)}`);
  },
  clearMarks(d) {
    const list = d.id ? [find(d.id)] : db.items;
    list.filter(i => i.parts.length > 1).forEach(i => {
      log(i.name, `Cleared + and - marks (${i.parts.join(' ')}), total stays ${total(i)}`);
      i.parts = [total(i)];
    });
  },
  saveItem(d) {
    need(d.name?.trim(), 'Enter the medicine name');
    need(whole(d.total), 'Quantity must be a whole number, 0 or more');
    need(+d.price >= 0 && whole(d.low), 'Price and low limit cannot be negative');
    const v = { name: d.name.trim(), unit: d.unit, exp: d.exp, price: +d.price, low: +d.low, note: d.note };
    if (!d.id) {
      db.items.push({ id: db.nextId++, ...v, parts: [+d.total] });
      return log(v.name, `Added new medicine, quantity ${d.total}`);
    }
    const i = find(d.id), old = total(i), diff = +d.total - old;
    const changes = Object.keys(v).filter(k => String(i[k]) !== String(v[k])).map(k => `${k}: "${i[k]}" → "${v[k]}"`);
    if (diff) { i.parts.push(diff); changes.push(`quantity ${diff > 0 ? '+' : ''}${diff}, total ${old} → ${d.total}`); }
    Object.assign(i, v);
    if (changes.length) log(i.name, 'Edited ' + changes.join('; '));
  },
  deleteItem(d) {
    const i = find(d.id);
    db.items = db.items.filter(x => x !== i);
    log(i.name, `Deleted (quantity was ${total(i)})`);
  },
  trade(d) {
    const i = find(d.itemId), qty = +d.qty, price = +d.price, buy = d.kind === 'buy', old = total(i);
    need(Number.isInteger(qty) && qty > 0, 'Quantity must be 1 or more');
    need(d.price !== '' && price >= 0, 'Enter the price per unit');
    need(d.party?.trim(), buy ? 'Enter the supplier' : 'Enter the customer');
    need(buy || d.seller?.trim(), 'Enter who sold it');
    need(buy || qty <= old, `Only ${old} in stock`);
    // Keep the earliest expiry while old stock remains
    if (buy && d.exp && (!old || !i.exp || d.exp < i.exp)) i.exp = d.exp;
    i.parts.push(buy ? qty : -qty);
    db.trades.push({ id: db.nextId++, kind: buy ? 'buy' : 'sell', itemId: i.id, name: i.name, qty, price, total: qty * price,
      party: d.party.trim(), seller: d.seller?.trim() || '', date: d.date, exp: d.exp || '' });
    log(i.name, `${buy ? 'Bought from' : 'Sold to'} ${d.party}${buy ? '' : ' by ' + d.seller}: ${buy ? '+' : '-'}${qty} at ${price}, total ${old} → ${total(i)}`);
  },
  undo(d) {
    const t = db.trades.find(x => x.id === +d.id); need(t, 'Record not found');
    const i = find(t.itemId), change = t.kind === 'buy' ? -t.qty : t.qty;
    need(total(i) + change >= 0, 'Cannot undo: that stock was already sold');
    i.parts.push(change);
    db.trades = db.trades.filter(x => x !== t);
    log(i.name, `Undid ${t.kind} of ${t.qty} (${t.party}), total now ${total(i)}`);
  }
};


async function excel() {
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('Inventory', { pageSetup: { fitToPage: true, fitToHeight: 0, paperSize: 9 } });
  ws.addRows([['HAYAT PHARMACY'], ['Annual inventory'], ['No', 'Medicine', 'Unit', 'Qty', 'Total Qty', 'Exp Date', 'Unit Price', 'Total Price']]);
  db.items.forEach((i, n) => {
    const r = n + 4, qty = i.parts.map((p, k) => k && p > 0 ? '+' + p : p).join(' ');
    ws.addRow([n + 1, i.name, i.unit, qty, total(i), i.exp ? i.exp.slice(5) + '/' + i.exp.slice(2, 4) : '',
      i.price || null, i.price ? { formula: `E${r}*G${r}`, result: total(i) * i.price } : null]);
  });
  [6, 44, 8, 14, 10, 10, 11, 13].forEach((w, k) => ws.getColumn(k + 1).width = w);
  ['A1:H1', 'A2:H2'].forEach(c => { ws.mergeCells(c); ws.getCell(c.split(':')[0]).alignment = { horizontal: 'center' }; });
  ws.getCell('A1').font = { bold: true, size: 18 };
  ws.eachRow((row, n) => { if (n > 2) row.eachCell({ includeEmpty: true }, c => {
    c.border = { top: { style: 'thin' }, bottom: { style: 'thin' }, left: { style: 'thin' }, right: { style: 'thin' } };
    if (n === 3) c.font = { bold: true };
  }); });
  const expense = db.trades.filter(t => t.kind === 'buy').reduce((sum, t) => sum + t.total, 0);
  ws.addRow([]);
  const last = ws.addRow([null, 'Total expense', null, null, null, null, null, expense]);
  ['B', 'H'].forEach(c => last.getCell(c).font = { bold: true });
  last.getCell('H').numFmt = '#,##0.##';
  await saveFile('hayat-inventory.xlsx', await wb.xlsx.writeBuffer());
}

let db, tab = 'Inventory', query = '', sort = 'no', from = '', to = '', submit;
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const total = i => i.parts.reduce((a, b) => a + b, 0);
const money = n => n.toLocaleString(undefined, { maximumFractionDigits: 2 });
const today = () => new Date().toLocaleDateString('en-CA');
const month = d => d ? d.slice(5) + '/' + d.slice(2, 4) : '';

const KEY = 'hayat-db';
function send(data) {
  const before = JSON.stringify(db);
  try { actions[data.type](data); localStorage.setItem(KEY, JSON.stringify(db)); }
  catch (e) { db = JSON.parse(before); return Promise.reject(e); }
  render(); return Promise.resolve();
}
async function saveFile(filename, data) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data])); a.download = filename; a.click();
}
const field = (label, name, value = '', type = 'text', extra = '') =>
  `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
function open(title, html, onSave) {
  $('#form h2').textContent = title; $('#fields').innerHTML = html; $('#error').textContent = '';
  submit = onSave; $('dialog').showModal();
}
$('#form').onsubmit = async e => {
  e.preventDefault();
  try { await submit(Object.fromEntries(new FormData(e.target))); $('dialog').close(); }
  catch (err) { $('#error').textContent = err.message; }
};
$('#cancel').onclick = () => $('dialog').close();

function editItem(id) {
  const i = db.items.find(x => x.id === id) || { name: '', unit: 'vial', parts: [], price: 0, low: 3 };
  open(id ? 'Edit medicine' : 'Add medicine',
    field('Medicine', 'name', i.name, 'text', 'required') + field('Unit', 'unit', i.unit) +
    field('Total quantity', 'total', total(i), 'number', 'min="0" required') +
    field('Expiry month', 'exp', i.exp, 'month') +
    field('Unit price', 'price', i.price, 'number', 'min="0" step="any"') +
    field('Low stock limit', 'low', i.low, 'number', 'min="0"') + field('Note', 'note', i.note),
    d => send({ ...d, type: 'saveItem', id }));
}
function trade(kind, id) {
  const buy = kind === 'buy';
  const options = db.items.map(i => `<option value="${i.id}" ${i.id === id ? 'selected' : ''}>${esc(i.name)} (${total(i)} in stock)</option>`).join('');
  open(buy ? 'Buy medicine' : 'Sell medicine',
    `<label>Medicine<select name="itemId">${options}</select></label>` +
    (buy ? field('Bought from (supplier)', 'party', '', 'text', 'required')
      : field('Sold by', 'seller', '', 'text', 'required') + field('Sold to (customer)', 'party', '', 'text', 'required')) +
    field('Quantity', 'qty', '', 'number', 'min="1" required') +
    field('Price per unit', 'price', '', 'number', 'min="0" step="any" required') +
    (buy ? field('Expiry month of this batch', 'exp', '', 'month') : '') +
    field('Date', 'date', today(), 'date', 'required'),
    d => send({ ...d, type: 'trade', kind }));
}
function adjust(id, sign) {
  open(sign > 0 ? 'Add quantity' : 'Subtract quantity', field('Quantity', 'qty', '', 'number', 'min="1" required'),
    d => send({ type: 'adjust', id, sign, qty: d.qty }));
}
function act(type, id, question) { open(question, '', () => send({ type, id })); }
const mark = p => `<span class="${p > 0 ? 'plus' : 'minus'}">${p > 0 ? '+' : ''}${p}</span>`;
const head = cols => '<tr>' + cols.map(c => `<th>${c}</th>`).join('') + '</tr>';
function rows() {
  const match = x => x.name.toLowerCase().includes(query.toLowerCase());
  if (tab === 'Inventory') {
    const now = today().slice(0, 7), d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + 3);
    const soon = d.toLocaleDateString('en-CA').slice(0, 7);
    const list = db.items.map((i, n) => ({ ...i, no: n + 1 })).filter(match);
    if (sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
    if (sort === 'qty') list.sort((a, b) => total(a) - total(b));
    if (sort === 'exp') list.sort((a, b) => (a.exp || '9999').localeCompare(b.exp || '9999'));
    return head(['No', 'Medicine', 'Unit', 'Qty', 'Total Qty', 'Exp Date', 'Unit Price', 'Total Price', 'Actions']) + list.map(i =>
      `<tr class="${!i.exp ? '' : i.exp < now ? 'expired' : i.exp <= soon ? 'soon' : ''}"><td>${i.no}</td><td>${esc(i.name)}<small>${esc(i.note)}</small></td><td>${esc(i.unit)}</td>
      <td class="num">${i.parts.map((p, k) => k ? mark(p) : p).join(' ')}</td><td class="num ${total(i) <= i.low ? 'low' : ''}">${total(i)}</td>
      <td>${month(i.exp)}</td><td>${i.price ? money(i.price) : ''}</td><td>${i.price ? money(i.price * total(i)) : ''}</td>
      <td><details class="menu"><summary aria-label="Actions">☰</summary><div class="drop">
      <button class="buy" onclick="trade('buy',${i.id})">Buy</button> <button class="sell" onclick="trade('sell',${i.id})">Sell</button>
      <button class="plain plus" onclick="adjust(${i.id},1)">+ Add</button> <button class="plain minus" onclick="adjust(${i.id},-1)">− Subtract</button>
      ${i.parts.length > 1 ? `<button class="plain wide" onclick="act('clearMarks',${i.id},'Clear the + and - for this medicine?')">Clear + and -</button> ` : ''}<button class="plain" aria-label="Edit" title="Edit" onclick="editItem(${i.id})">✏️</button> <button class="plain" aria-label="Delete" title="Delete" onclick="act('deleteItem',${i.id},'Delete this medicine?')">🗑️</button></div></details></td></tr>`).join('');
  }
  if (tab === 'History') return head(['Date and time', 'Medicine', 'Change']) + db.log.filter(match).reverse()
    .map(l => `<tr><td>${new Date(l.at).toLocaleString()}</td><td>${esc(l.name)}</td><td>${esc(l.text).replace(/(^|\s)([+-]\d+)/g, (m, gap, n) => gap + mark(+n))}</td></tr>`).join('');
  const list = db.trades.filter(t => tab === 'Reports' ? (!from || t.date >= from) && (!to || t.date <= to) : t.kind === tab.toLowerCase() && match(t)).reverse();
  return head(['Date', 'Type', 'Medicine', 'Supplier / Customer', 'Sold by', 'Qty', 'Price', 'Total', '']) + list.map(t =>
    `<tr><td>${esc(t.date)}</td><td class="${t.kind === 'buy' ? 'plus' : 'minus'}">${t.kind}</td><td>${esc(t.name)}</td><td>${esc(t.party)}</td><td>${esc(t.seller)}</td><td>${mark(t.kind === 'buy' ? t.qty : -t.qty)}</td><td>${money(t.price)}</td><td>${money(t.total)}</td>
    <td><button class="plain" onclick="act('undo',${t.id},'Undo this record and restore stock?')">Undo</button></td></tr>`).join('');
}
function tools() {
  if (tab === 'Reports') {
    const sum = k => db.trades.filter(t => t.kind === k && (!from || t.date >= from) && (!to || t.date <= to)).reduce((a, t) => a + t.total, 0);
    const stat = (l, v) => `<div class="stat">${l}<b>${money(v)}</b></div>`;
    return `From <input type="date" value="${from}" onchange="from=this.value;render()"> To <input type="date" value="${to}" onchange="to=this.value;render()">` +
      stat('Total expense', sum('buy')) + stat('Total income', sum('sell')) + stat('Income minus expense', sum('sell') - sum('buy'));
  }
  const add = { Inventory: `<button onclick="editItem()">Add medicine</button> <button class="plain" onclick="act('clearMarks',0,'Clear the + and - for all medicines?')">Clear all + and -</button>`, Buy: `<button class="buy" onclick="trade('buy')">New purchase</button>`, Sell: `<button class="sell" onclick="trade('sell')">New sale</button>` }[tab] || '';
  const order = tab === 'Inventory' ? `<select onchange="sort=this.value;render()">${[['no', 'Sheet order'], ['name', 'By name'], ['qty', 'Lowest quantity'], ['exp', 'Earliest expiry']]
    .map(([v, l]) => `<option value="${v}" ${v === sort ? 'selected' : ''}>${l}</option>`).join('')}</select>` : '';
  return `${add}<input type="search" placeholder="Search medicine" value="${esc(query)}" oninput="query=this.value;$('#table').innerHTML=rows()">${order}`;
}
function render() {
  $('nav').innerHTML = ['Inventory', 'Buy', 'Sell', 'History', 'Reports'].map(t =>
    `<button class="${t === tab ? 'on' : ''}" onclick="tab='${t}';query='';render()">${t}</button>`).join('');
  $('#tools').innerHTML = tools(); $('#table').innerHTML = rows();
}
$('#excel').onclick = () => excel().catch(() => {});
$('#backup').onclick = () => saveFile('hayat-backup.json', JSON.stringify(db)).catch(() => {});
$('#restore').onchange = async e => {
  const text = await e.target.files[0].text(); e.target.value = '';
  open('Replace all data with this backup?', '', async () => {
    const d = JSON.parse(text);
    if (!Array.isArray(d.items) || !Array.isArray(d.trades) || !Array.isArray(d.log)) throw new Error('This is not a Hayat backup file');
    localStorage.setItem(KEY, text); db = d; render();
  });
};
try { db = JSON.parse(localStorage.getItem(KEY)); } catch {}
db ||= seed();
render();

// Show the open menu on top of the table, next to its burger button
const closeMenus = keep => document.querySelectorAll('.menu[open]').forEach(m => { if (m !== keep) m.open = false; });
document.addEventListener('toggle', e => {
  const m = e.target;
  if (!m.matches('.menu') || !m.open) return;
  closeMenus(m);
  const at = m.querySelector('summary').getBoundingClientRect(), drop = m.querySelector('.drop');
  const below = at.bottom + drop.offsetHeight <= innerHeight;
  drop.style.top = Math.max(4, below ? at.bottom : at.top - drop.offsetHeight) + 'px';
  drop.style.left = Math.max(4, Math.min(at.right - drop.offsetWidth, innerWidth - drop.offsetWidth - 4)) + 'px';
}, true);
document.addEventListener('click', e => closeMenus(e.target.closest('button') ? null : e.target.closest('.menu')));
document.addEventListener('scroll', () => closeMenus(), true);

// Label each cell with its column name, for the card layout on phones
new MutationObserver(() => {
  const names = [...document.querySelectorAll('#table th')].map(th => th.textContent);
  document.querySelectorAll('#table tr').forEach(tr => [...tr.cells].forEach((td, i) => {
    if (td.tagName === 'TD') td.dataset.label = names[i];
  }));
}).observe($('#table'), { childList: true, subtree: true });
render();

// Remove the "Check ..." reminders, including ones already saved on this phone
db.items.forEach(i => { if (/^Check\b/.test(i.note || '')) i.note = ''; });
render();

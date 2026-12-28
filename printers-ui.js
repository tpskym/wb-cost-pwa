import {getPrinters, savePrinter, setPrinterStatus} from './printers.js?v=0.2.592';

const groups = {
  active: ['В работе', 'Нет рабочих принтеров. Добавьте принтер или верните его из ремонта или архива.'],
  repair: ['На ремонте', 'Сейчас в ремонте нет принтеров.'],
  archived: ['Архив', 'В архиве пока нет принтеров.']
};

export function mountExpenseSections({root, database, save, notify = () => {}, mountExpenses, confirmAction}) {
  const doc = root.ownerDocument;
  root.innerHTML = `
    <div class="expense-switch" role="group" aria-label="Разделы затрат">
      <button type="button" aria-pressed="true" data-section="expenses">Затраты</button>
      <button type="button" aria-pressed="false" data-section="printers">Принтеры</button>
    </div>
    <div data-expenses-panel></div>
    <section hidden class="panel printer-directory" aria-label="Принтеры">
      <h2>Принтеры</h2>
      <p>В заказах можно выбрать только принтеры в работе. Изменения в справочнике не влияют на затраты и историю печати.</p>
      <form>
        <h3>Новый принтер</h3>
        <div class="printer-fields">
          <label>Марка<input required name="brand" maxlength="100" placeholder="Например, Bambu Lab"></label>
          <label>Название<input required name="name" maxlength="200" placeholder="Например, A1 № 2"></label>
        </div>
        <div class="printer-actions">
          <button type="submit" class="primary">Добавить принтер</button>
          <button type="button" hidden>Отмена</button>
        </div>
      </form>
      <div role="alert"></div>
      <div class="expense-switch" role="group" aria-label="Состояние принтеров"></div>
      <div class="printer-rows" aria-live="polite"></div>
    </section>`;

  const expenses = root.querySelector('[data-expenses-panel]');
  const panel = root.querySelector('.printer-directory');
  mountExpenses({root: expenses, database, save, notify});
  const sections = root.querySelectorAll('[data-section]');
  for (const button of sections) button.onclick = () => {
    for (const item of sections) item.setAttribute('aria-pressed', String(item === button));
    expenses.hidden = button.dataset.section !== 'expenses';
    panel.hidden = !expenses.hidden;
  };

  const form = panel.querySelector('form');
  const brand = form.elements.namedItem('brand');
  const name = form.elements.namedItem('name');
  const cancel = form.querySelector('[type=button]');
  const error = panel.querySelector('[role=alert]');
  const filters = panel.querySelector('.expense-switch');
  const rows = panel.querySelector('.printer-rows');
  let editing, selected = 'active', busy = false;

  function edit(printer) {
    editing = printer?.id;
    brand.value = printer?.brand ?? '';
    name.value = printer?.name ?? '';
    cancel.hidden = !printer;
    form.querySelector('h3').textContent = printer ? 'Изменить принтер' : 'Новый принтер';
    form.querySelector('[type=submit]').textContent = printer ? 'Сохранить изменения' : 'Добавить принтер';
    error.textContent = '';
    if (!busy) brand.focus();
  }
  cancel.onclick = () => edit();

  async function commit(action, message) {
    if (busy) return;
    const previous = doc.activeElement;
    busy = true;
    error.textContent = '';
    const controls = panel.querySelectorAll('input, button');
    for (const control of controls) control.disabled = true;
    try {
      const result = await action();
      if (!result) return;
      draw();
      notify(message);
    } catch (reason) {
      error.textContent = reason.message || 'Не удалось сохранить изменения';
      error.scrollIntoView?.({block: 'nearest'});
    } finally {
      for (const control of controls) control.disabled = false;
      busy = false;
      if (!panel.hidden && panel.contains(previous)) previous.focus();
      else if (!panel.hidden && !previous?.isConnected) filters.querySelector('[aria-pressed=true]').focus();
    }
  }

  form.onsubmit = event => {
    event.preventDefault();
    return commit(async () => {
      const printer = await savePrinter(database, {id: editing, brand: brand.value, name: name.value}, save);
      selected = printer.status;
      edit();
      return printer;
    }, editing ? 'Изменения сохранены' : 'Принтер добавлен');
  };

  function changeStatus(printer, status, label) {
    return commit(async () => {
      if (status !== 'active' && !await confirmAction(
        printer.status === 'active'
          ? 'Принтер исчезнет из выбора в заказах. Его текущие задания останутся в статусе «Печатается». Для них нужно будет выбрать принтер заново.'
          : 'Принтер переместится из ремонта в архив. Позже его можно будет вернуть в работу.',
        {title: `${label} — ${printer.brand} ${printer.name}?`, accept: label, document: doc}
      )) return;
      return setPrinterStatus(database, printer.id, status, save);
    }, `${printer.name} · ${groups[status][0]}`);
  }

  for (const status of Object.keys(groups)) {
    const filter = doc.createElement('button');
    filter.type = 'button';
    filter.dataset.status = status;
    filter.onclick = () => {
      selected = status;
      draw();
    };
    filters.append(filter);
  }

  function draw() {
    const printers = getPrinters(database);
    for (const filter of filters.children) {
      const status = filter.dataset.status;
      filter.setAttribute('aria-pressed', String(status === selected));
      filter.textContent = `${groups[status][0]} · ${printers.filter(item => item.status === status).length}`;
    }
    rows.replaceChildren();
    for (const printer of printers.filter(item => item.status === selected)) {
      const row = doc.createElement('article');
      row.innerHTML = '<div><strong></strong><span></span></div><div class="printer-actions"></div>';
      row.querySelector('strong').textContent = printer.name;
      row.querySelector('span').textContent = printer.brand;
      const addButton = (label, action) => {
        const button = doc.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.onclick = action;
        row.lastElementChild.append(button);
      };
      addButton('Изменить', () => edit(printer));
      const transition = (status, label) => addButton(label, () => changeStatus(printer, status, label));
      if (selected === 'active') transition('repair', 'Отправить в ремонт');
      else transition('active', 'Вернуть в работу');
      if (selected !== 'archived') transition('archived', 'В архив');
      rows.append(row);
    }
    if (!rows.childElementCount) rows.textContent = groups[selected][1];
  }
  draw();
}

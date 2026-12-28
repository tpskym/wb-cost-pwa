import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as settle} from 'node:timers/promises';
import {JSDOM} from 'jsdom';
import {mountExpenses} from '../expenses.js';
import {getPrinters} from '../printers.js';
import {mountExpenseSections} from '../printers-ui.js';

function setup(t) {
  const dom = new JSDOM('<main></main>');
  t.after(() => dom.window.close());
  const root = dom.window.document.querySelector('main');
  const database = {expenses: [], expenseCategories: []};
  const state = {allow: false, fail: false, saves: 0, prompts: [], notices: []};
  const find = selector => root.querySelector(selector);
  mountExpenseSections({
    root, database, mountExpenses,
    notify: text => state.notices.push(text),
    save: async () => { state.saves++; return !state.fail; },
    confirmAction: async (_, options) => { state.prompts.push(options.accept); return state.allow; }
  });
  const button = label => [...root.querySelectorAll('.printer-directory button')].find(item => item.textContent === label);
  const submit = async (brand, name) => {
    find('.printer-directory [name=brand]').value = brand;
    find('.printer-directory [name=name]').value = name;
    find('.printer-directory [type=submit]').click();
    await settle();
  };
  return {find, state, button, submit, printers: () => getPrinters(database)};
}

test('Переключение подразделов сохраняет ввод затрат, добавление и правка сохраняют один принтер', async t => {
  const {find, submit, button, printers, state} = setup(t);
  const note = '[data-expense-form] [name=description]';
  assert.equal(find('.printer-directory').hidden, true);
  find(note).value = 'Тестовый расход';
  find('[data-section=printers]').click();
  assert.equal(find('[data-expenses-panel]').hidden, true);
  assert.equal(state.saves, 0);
  await submit('Марка', '<b>Тест</b>');
  assert.equal(find('.printer-rows strong').textContent, '<b>Тест</b>');
  assert.equal(find('.printer-rows b'), null);
  const id = printers()[0].id;
  button('Изменить').click();
  assert.equal(find('.printer-directory [name=brand]').value, 'Марка');
  await submit('Марка', 'Второй');
  assert.equal(printers().length, 1);
  assert.equal(printers()[0].id, id);
  assert.equal(printers()[0].name, 'Второй');
  find('[data-section=expenses]').click();
  assert.equal(find(note).value, 'Тестовый расход');
  assert.equal(find('[data-expenses-panel]').hidden, false);
});

test('Отмена, ремонт, архив из ремонта и возврат принтера в работу', async t => {
  const {find, submit, button, printers, state} = setup(t);
  find('[data-section=printers]').click();
  await submit('Марка', 'Север');
  button('Отправить в ремонт').click();
  await settle();
  assert.equal(state.saves, 1);
  assert.equal(printers()[0].status, 'active');
  state.allow = true;
  for (const [label, status] of [['Отправить в ремонт', 'repair'], ['В архив', 'archived'], ['Вернуть в работу', 'active']]) {
    button(label).click();
    await settle();
    assert.equal(printers()[0].status, status);
    assert.equal(find('.printer-rows article'), null);
    const filter = find(`[data-status="${status}"]`);
    assert.match(filter.textContent, /1$/);
    filter.click();
    assert.equal(find('.printer-rows strong').textContent, 'Север');
  }
  assert.deepEqual(state.prompts, ['Отправить в ремонт', 'Отправить в ремонт', 'В архив']);
});

test('После ошибки записи черновик доступен для повтора без ложного сообщения об успехе', async t => {
  const {find, submit, printers, state} = setup(t);
  find('[data-section=printers]').click();
  state.fail = true;
  await submit('Марка', 'Юг');
  assert.equal(printers().length, 0);
  assert.equal(state.notices.length, 0);
  assert.ok(find('.printer-directory [role=alert]').textContent);
  assert.equal(find('.printer-directory [name=name]').value, 'Юг');
  state.fail = false;
  find('.printer-directory [type=submit]').click();
  await settle();
  assert.equal(printers().length, 1);
  assert.equal(state.notices.length, 1);
});

import { expect, test, type Page } from '@playwright/test';

import { go, newName, register, trackErrors } from './helpers';

// One small round of every solo game: the button works, a result shows up, nothing crashes.
test.describe.configure({ mode: 'serial' });
let page: Page;
let errors: string[];

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
  errors = trackErrors(page);
  await register(page, newName('gina'));
});
test.afterAll(() => expect(errors).toEqual([]));

const main = () => page.locator('main');
const button = (name: string | RegExp) => main().getByRole('button', { name }).first();

test('dice', async () => {
  await go(page, '/play/dice');
  await button('Würfeln').click();
  await expect(main().getByText(/^\d{1,2},\d{2}$/).first()).toBeVisible(); // the rolled number, win or lose
});

test('crash is back and opens', async () => {
  await go(page, '/play/crash');
  await expect(main().getByRole('heading', { name: 'Crash' })).toBeVisible();
});

test('crash takes two bets per round', async () => {
  await go(page, '/play/crash');
  await button('Zweiter Einsatz').click();
  const place = main().getByRole('button', { name: 'Einsatz platzieren' });
  await expect(main().getByText(/^[5-7]\.\ds$/)).toBeVisible({ timeout: 25_000 }); // start of a waiting phase: plenty of time left to bet
  await expect(place).toHaveCount(2);
  await place.first().click();
  await expect(place).toHaveCount(1);
  await place.first().click();
  const cancel = main().getByRole('button', { name: 'Einsatz zurückziehen' });
  await expect(cancel).toHaveCount(2); // both bets are in; they just ride the round out
});

test('avia masters', async () => {
  await go(page, '/play/avia');
  await button('Turbo').click();
  await button('Starten').click();
  await expect(button('Unterwegs')).toBeDisabled(); // no second round while one is flying
  await expect(main().getByText(/Gelandet mit ×|Ins Wasser gestürzt/)).toBeVisible({ timeout: 15_000 });
  await expect(button('Starten')).toBeEnabled();
  // next round without a reload: the result clears, the plane flies again, a new result shows
  await button('Starten').click();
  await expect(main().getByText('Das Flugzeug ist unterwegs …')).toBeVisible();
  await expect(main().getByText(/Gelandet mit ×|Ins Wasser gestürzt/)).toBeVisible({ timeout: 15_000 });
  await expect(button('Starten')).toBeEnabled();
});

test('plinko', async () => {
  await go(page, '/play/plinko');
  await button('Ball fallen lassen').click();
  await expect(main().getByText('Letzte Bälle')).toBeVisible();
});

test('plinko autoplay drops several balls and stops on request', async () => {
  await go(page, '/play/plinko');
  await main().getByRole('button', { name: '10', exact: true }).click();
  await expect(main().getByText(/Sitzung: [3-9]/)).toBeVisible({ timeout: 20_000 });
  await button(/^Stopp/).click();
  await expect(button('Ball fallen lassen')).toBeVisible();
});

test('slots', async () => {
  await go(page, '/play/slots');
  await button(/^Drehen|^Spin/).click();
  // A win can start free spins, which play on by themselves for a while.
  await expect(button(/^Drehen|^Spin/)).toBeEnabled({ timeout: 75_000 });
});

test('keno', async () => {
  await go(page, '/play/keno');
  await button('Zufällig').click();
  await button('Ziehen').click();
  await expect(main().getByText(/Treffer/).first()).toBeVisible();
});

test('scratch card', async () => {
  await go(page, '/play/scratch');
  await button(/Los kaufen/).click();
  await button('Alles aufdecken').click();
  await expect(main().getByText(/NVC|Leider nichts/).first()).toBeVisible();
});

test('tower', async () => {
  await go(page, '/play/tower');
  await button('Start').click();
  await main().getByRole('button', { name: 'Stockwerk 1, Tür 1' }).click();
  await expect(main().getByText(/Stockwerk 2 von 8|In die Falle getappt/)).toBeVisible();
});

test('mines', async () => {
  await go(page, '/play/mines');
  await button('Start').click();
  await main().getByRole('button', { name: 'Feld 1', exact: true }).click();
  await expect(main().getByText(/Nächstes Feld|Mine getroffen/)).toBeVisible();
});

test('hi-lo', async () => {
  await go(page, '/play/hilo');
  await button('Start').click();
  await button(/^Höher/).click();
  await expect(page.getByRole('button', { name: /^Start|^Auszahlen/ }).first()).toBeVisible();
});

test('coinflip against the house', async () => {
  await go(page, '/play/coinflip');
  await button('Münze werfen').click();
  await expect(main().getByText(/gewonnen!|leider daneben\./).first()).toBeVisible();
});

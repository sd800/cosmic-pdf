import assert from 'node:assert/strict';
import {cp, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {viewerPdf} from '../../test/fixtures/pdf-viewer.mjs';

const {chromium} = await import(pathToFileURL(process.env.PDF_PLAYWRIGHT).href);
const folder = await mkdtemp(join(tmpdir(), 'cpdf-local-paint-'));
const file = join(folder, 'Lecture 中文 #1.PDF');
await writeFile(file, viewerPdf(3));
const source = pathToFileURL(file).href + '#page=2';
let context;

async function rendered(page) {
  // The outer frame lives in a browser-closed shadow tree. Playwright cannot
  // locate it by selector, so use the browser's frame list.
  for (let trial = 0; trial < 320; trial++) {
    const view = page.frames().find(frame => frame.url().includes('/pdf-viewer/viewer.html'));
    if (view) {
      await view.waitForFunction(() => document.querySelector('#page')?.value === '2' &&
        document.querySelector('#count')?.textContent === '3' &&
        document.querySelector('.page[data-page-number="2"] canvas')?.width > 0);
      return view;
    }
    await page.waitForTimeout(25);
  }
  assert.fail('The local reader did not reopen.');
}

try {
  context = await chromium.launchPersistentContext(join(folder, 'profile'), {
    headless:true,
    viewport:{width:1200,height:900},
    executablePath:process.env.PDF_CHROME,
    ignoreDefaultArgs:['--disable-extensions'],
    args:['--enable-unsafe-extension-debugging'],
  });
  const loader = await context.browser().newBrowserCDPSession();
  const slow = process.env.PDF_SLOW_RELOAD === '1';
  let extension = resolve('extension');
  if (slow) {
    const copy = join(folder, 'extension');
    await cp(extension, copy, {recursive:true});
    const boot = join(copy, 'workspaces/pdf-reader/boot.js');
    const source = await readFile(boot, 'utf8');
    const delayed = source.replace("chrome.storage.local.get('settings').then",
      "new Promise(resolve => setTimeout(resolve, 5600)).then(() => chrome.storage.local.get('settings')).then");
    assert.notEqual(source, delayed, 'delay the MIME host preference read in the test copy');
    await writeFile(boot, delayed);
    extension = copy;
  }
  const {id} = await loader.send('Extensions.loadUnpacked', {path:extension});
  const settings = await context.newPage();
  await settings.goto(`chrome-extension://${id}/settings/index.html`);
  assert.equal(await settings.evaluate(() => chrome.extension.isAllowedFileSchemeAccess()), true);
  const cases = [['dark','light'],['light','dark'],['auto','dark'],['auto','light']];
  for (const [appearance, system] of slow ? cases.slice(0, 2) : cases) {
    const dark = appearance === 'dark' || (appearance === 'auto' && system === 'dark');
    const background = dark ? 'rgb(18, 20, 22)' : 'rgb(232, 234, 237)';
    const expectedScript = appearance === 'auto' ? 'paint.js' : 'paint-' + appearance + '.js';
    await settings.evaluate(async appearance => {
      const {settings} = await chrome.storage.local.get('settings');
      await chrome.storage.local.set({settings:{...settings, appearance, enabled:true, aiEnabled:false, sampling:1}});
    }, appearance);
    let registration;
    for (let trial = 0; trial < 100; trial++) {
      [registration] = await settings.evaluate(() => chrome.scripting.getRegisteredContentScripts({ids:['cpdf-local-loading-paint']}));
      if (registration?.js[0].endsWith('/' + expectedScript)) break;
      await settings.waitForTimeout(25);
    }
    assert.ok(registration?.persistAcrossSessions && registration.js[0].endsWith('/' + expectedScript));
    assert.deepEqual(registration.matches, ['file:///*']);
    assert.equal(registration.allFrames, false);

    const page = await context.newPage();
    await page.emulateMedia({colorScheme:system});
    await page.goto(source);
    await rendered(page);
    await page.waitForFunction(background => getComputedStyle(document.body).backgroundColor === background, background);
    const host = page.frames().find(frame => frame.url().includes('/pdf-reader/mime.html'));
    await host.evaluate(dark => localStorage.setItem('appearance', dark ? 'light' : 'dark'), dark);

    const session = await context.newCDPSession(page);
    const frames = [];
    session.on('Page.screencastFrame', ({data, sessionId}) => {
      frames.push(data);
      void session.send('Page.screencastFrameAck', {sessionId}).catch(() => {});
    });
    await session.send('Page.enable');
    await session.send('Page.startScreencast', {format:'png', maxWidth:320, maxHeight:240});
    await session.send('Page.reload', {ignoreCache:slow});
    for (let trial = 0; trial < 100 && !host.isDetached(); trial++) await page.waitForTimeout(25);
    assert.ok(host.isDetached(), 'the recorded frames include a real navigation');
    const view = await rendered(page);
    assert.equal(page.url(), source);
    assert.equal(await view.locator('html').evaluate(node => getComputedStyle(node).backgroundColor), background);
    assert.equal(await page.locator('body').evaluate(node => getComputedStyle(node).backgroundColor), background);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await session.send('Page.stopScreencast');
    assert.ok(frames.length >= 2, 'capture the transition, not only the settled page');

    const margins = await page.evaluate(async frames => {
      const canvas = new OffscreenCanvas(1, 1);
      const context = canvas.getContext('2d', {willReadFrequently:true});
      const colors = [];
      for (const png of frames) {
        const bytes = Uint8Array.from(atob(png), character => character.charCodeAt(0));
        const image = await createImageBitmap(new Blob([bytes], {type:'image/png'}));
        const y = Math.round(image.height * .45);
        for (const x of [Math.round(image.width * .035), Math.round(image.width * .965)]) {
          context.drawImage(image, x, y, 1, 1, 0, 0, 1, 1);
          colors.push([...context.getImageData(0, 0, 1, 1).data].slice(0, 3));
        }
        image.close();
      }
      return colors;
    }, frames);
    assert.ok(margins.every(rgb => dark ? Math.max(...rgb) < 90 : Math.min(...rgb) > 180 && Math.max(...rgb) < 252),
      `${appearance} / ${system} produced a mismatched reload frame: ${JSON.stringify(margins)}`);
    await page.close();
    console.log(`Local PDF reload: ${appearance} with system ${system} retained its workspace palette and page destination.`);
  }
} finally {
  await context?.close();
  await rm(folder, {recursive:true, force:true});
}

// 모의 백엔드(window.go, window.runtime)로 마법사 전체를 조작하는 UI 테스트
// 사용: node ui-mock.mjs <wide|tall>  (run.sh가 영상 생성과 실행을 맡음)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import {chromium} from 'playwright-core';

const HERE = path.dirname(new URL(import.meta.url).pathname);
const DIST = path.join(HERE, '..', '..', 'frontend', 'dist');
const CACHE = path.join(HERE, '.cache');
const VIDEO = process.argv[2] || 'wide';
const OUT = path.join(CACHE, 'shots', VIDEO);
fs.mkdirSync(OUT, {recursive: true});

const TYPES = {'.js': 'text/javascript', '.css': 'text/css', '.webm': 'video/webm', '.html': 'text/html'};

function serve(req, res) {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = p.startsWith('/video/') ? path.join(CACHE, p.slice(7)) : path.join(DIST, p === '/' ? 'index.html' : p);
    if (!fs.existsSync(file)) {
        res.writeHead(404).end();
        return;
    }
    const size = fs.statSync(file).size;
    const type = TYPES[path.extname(file)] || 'application/octet-stream';
    const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    if (m) {
        const start = m[1] ? +m[1] : 0;
        const end = m[2] ? +m[2] : size - 1;
        res.writeHead(206, {'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${size}`,
            'Content-Length': end - start + 1, 'Accept-Ranges': 'bytes'});
        fs.createReadStream(file, {start, end}).pipe(res);
    } else {
        res.writeHead(200, {'Content-Type': type, 'Content-Length': size, 'Accept-Ranges': 'bytes'});
        fs.createReadStream(file).pipe(res);
    }
}

// 브라우저에 넣는 가짜 Go 바인딩
function installMock({video, meta}) {
    const handlers = {};
    const emit = (name, data) => (handlers[name] || []).forEach((cb) => cb(data));
    window.runtime = {
        EventsOnMultiple(name, cb) {
            (handlers[name] ||= []).push(cb);
            return () => { handlers[name] = handlers[name].filter((x) => x !== cb); };
        },
        EventsOff() {},
    };
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    async function fakeProgress(name, stages, ms) {
        for (const stage of stages) {
            for (let p = 0; p <= 100; p += 20) {
                emit(name, {percent: p, remaining: (100 - p) / 10, stage});
                await sleep(ms);
            }
        }
    }
    window.__mock = {exportReq: null, analyzeReq: null, failDownload: null, closed: 0,
        folder: 'C:\\Users\\강사\\Desktop'};
    window.go = {main: {App: {
        Download: async () => {
            if (window.__mock.failDownload) {
                await sleep(200);
                throw window.__mock.failDownload;
            }
            await fakeProgress('download:progress', ['start', 'download', 'merge'], 60);
            return {url: `/video/${video}.webm`, duration: 20, width: meta.w, height: meta.h, name: '유튜브 영상', lowered: true};
        },
        OpenLocal: async () => ({}),
        RecentVideos: async () => window.__mock.recent ?? Array.from({length: 5}, (_, i) => ({
            id: `2026092${i}-120000`, title: `최근 영상 ${i + 1}`, duration: 60 * (i + 1), savedAt: Date.now() - i * 86400000,
        })),
        OpenRecent: async (id) => {
            window.__mock.openRecentId = id;
            await fakeProgress('download:progress', ['start'], 30);
            return {url: `/video/${video}.webm`, duration: 20, width: meta.w, height: meta.h, name: '최근 영상 1', reused: true};
        },
        CloseVideo: async () => { window.__mock.closed++; },
        Track: async (req) => {
            window.__mock.trackReq = req;
            await fakeProgress('track:progress', ['track'], 30);
            const fps = 30;
            const start = Math.max(req.start, req.time - 1);
            const n = Math.round(3 * fps);
            const frames = Array.from({length: n}, (_, i) => [req.rect.x + 0.002 * i, req.rect.y, req.rect.w, req.rect.h]);
            return {id: 7, start, fps, frames, lostStart: false, lostEnd: true};
        },
        Analyze: async (req) => {
            window.__mock.analyzeReq = req;
            window.__mock.analyzeCount = (window.__mock.analyzeCount || 0) + 1;
            await fakeProgress('analyze:progress', [`analyze_${req.kind}`], 40);
            const fps = 30;
            window.__mock.covers = window.__mock.covers || {};
            const prev = (!req.fresh && window.__mock.covers[req.kind]) || [];
            const spans = [...prev, ...req.segments.map((g) => [g.start, g.end])].sort((a, b) => a[0] - b[0]);
            const merged = [];
            for (const [a, b] of spans) {
                const last = merged[merged.length - 1];
                if (last && a <= last[1]) last[1] = Math.max(last[1], b);
                else merged.push([a, b]);
            }
            window.__mock.covers[req.kind] = merged;
            const box = (t) => (req.kind === 'plate' ? [0.15, 0.6, 0.1, 0.05, 1] : [0.35 + 0.1 * t / 20, 0.2, 0.2, 0.3, 1]);
            const parts = merged.map(([a, b]) => ({start: a, frames: Array.from({length: Math.round((b - a) * fps)}, (_, i) => [box(a + i / fps)])}));
            const found = parts.reduce((n, p) => n + p.frames.length, 0);
            return {kind: req.kind, fps, parts, found, tracks: 1};
        },
        Export: async (req) => {
            window.__mock.exportReq = req;
            window.__mock.exportCount = (window.__mock.exportCount || 0) + 1;
            await fakeProgress('export:progress', ['export'], 80);
            return `${window.__mock.folder}\\${req.fileName}.mp4`;
        },
        Cancel: async () => {},
        OutputFolder: async () => window.__mock.folder,
        DefaultFileName: async () => '운전강의_20260928_1405',
        ChooseOutputFolder: async () => { window.__mock.folder = 'D:\\강의영상'; return window.__mock.folder; },
        OpenOutputFolder: async () => {},
    }}};
}

const server = http.createServer(serve);
await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
const meta = VIDEO === 'wide' ? {w: 1280, h: 720} : {w: 540, h: 960};

const browser = await chromium.launch({executablePath: process.env.CHROME});
const page = await browser.newPage({viewport: {width: 1280, height: Number(process.env.VIEW_H) || 770}});
const logs = [];
page.on('console', (m) => logs.push(`[${m.type()}] ${m.text()}`));
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
await page.addInitScript(installMock, {video: VIDEO, meta});

const results = [];
const check = (name, ok, detail = '') => results.push(`${ok ? 'PASS' : 'FAIL'} ${name} ${detail}`);
process.on('uncaughtException', (e) => {
    console.log(results.join('\n'));
    console.error(e);
    process.exit(1);
});
const shot = (n) => page.screenshot({path: path.join(OUT, `${n}.png`)});
const click = (text) => page.getByRole('button', {name: text, exact: true}).click();
const nextBtn = () => page.getByRole('button', {name: '다음 ▶'});
const videoReady = () => page.waitForFunction(() => document.querySelector('video')?.readyState >= 1);
const seekTo = (t) => page.$eval('input.seek', (el, v) => {
    el.value = String(v);
    el.dispatchEvent(new Event('input'));
    el.dispatchEvent(new Event('change'));
}, t);
// 3단계 재생 막대는 이어 붙인 시각이라, 원본 초로 옮길 때는 video를 직접 옮기고 seeked를 기다린다
const seekSrc = (t) => page.$eval('video', (v, t) => new Promise((ok) => {
    v.addEventListener('seeked', () => ok(), {once: true});
    v.currentTime = t;
}), t);
// 직접 가림 두 곳(흐린 빨강·노랑이 주황으로 보일 수 있음)은 빼고 센다. box는 3단계에서 정해짐
const MANUAL_AREAS = [[0.08, 0.18, 0.42, 0.52], [0.58, 0.68, 0.92, 0.92]];
const orangeCount = () => page.$eval('.mask-canvas', (c, a) => {
    const r = c.getBoundingClientRect();
    const k = c.width / r.width;
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) {
        if (!(d[i] > 240 && d[i + 1] > 130 && d[i + 1] < 170 && d[i + 2] < 30)) continue;
        const p = i / 4;
        const fx = ((p % c.width) / k + r.left - a.b.x) / a.b.w;
        const fy = (Math.floor(p / c.width) / k + r.top - a.b.y) / a.b.h;
        if (!a.areas.some(([x0, y0, x1, y1]) => fx >= x0 && fx <= x1 && fy >= y0 && fy <= y1)) n++;
    }
    return n;
}, {b: box, areas: MANUAL_AREAS});

// 1단계
await page.goto(base);
await shot('1-start');
check('상단 단계 표시', (await page.textContent('.step-label')).includes('1 / 4'));
check('첫 화면 이전 버튼 숨김', await page.$eval('.navbar .btn.nav', (b) => getComputedStyle(b).visibility === 'hidden'));
check('다음 버튼 비활성', await nextBtn().isDisabled());
check('붙여넣기 버튼 없음', (await page.getByRole('button', {name: '붙여넣기'}).count()) === 0);
check('주소 칸에 포커스', await page.evaluate(() => document.activeElement?.classList.contains('url-input')));
await click('영상 받기');
check('빈 주소 안내', (await page.textContent('.message.error')).includes('비어'));
await page.evaluate(() => { window.__mock.failDownload = '영상을 받지 못했습니다. 인터넷 연결을 확인하고 다시 눌러 주세요.'; });
await page.fill('.url-input', 'https://youtu.be/dQw4w9WgXcQ?si=abc');
await click('영상 받기');
await page.waitForSelector('.message.error');
check('다운로드 실패 안내', (await page.textContent('.message.error')).includes('인터넷'));
await page.evaluate(() => { window.__mock.failDownload = null; });
await page.press('.url-input', 'Enter');
await page.waitForSelector('.progress:not([hidden])');
check('다운로드 중 다음 잠금', await nextBtn().isDisabled());
await page.waitForSelector('.loaded-card:not([hidden])');
await shot('1-loaded');
check('1080p를 못 받았으면 720p 안내', (await page.textContent('.loaded-card')).includes('720p로 받았습니다'));

// 2단계
await click('다음 ▶');
await videoReady();
await page.evaluate(() => { document.querySelector('video').__mark = 'same'; });
let videoRequests = 0;
page.on('request', (r) => { if (r.url().includes('/video/')) videoRequests++; });
await seekTo(8);
await page.waitForTimeout(300);
await click('여기서 끝');
await seekTo(12);
await page.waitForTimeout(300);
await click('여기서 시작');
check('끝보다 늦은 시작 → 오류 안내', (await page.$('.guide-line.error')) !== null);
check('오류 시 다음 비활성', await nextBtn().isDisabled());
await seekTo(3);
await page.waitForTimeout(300);
await click('여기서 시작');
await seekTo(13.5);
await page.waitForTimeout(300);
await click('여기서 끝');
await page.waitForTimeout(200);
await shot('2-trim');
const vals = await page.$$eval('.mark-card .value', (els) => els.map((e) => e.textContent));
check('시작/끝/길이 표시', vals[0] === '00:03.0' && vals[1] === '00:13.5' && vals[2] === '10.5초', JSON.stringify(vals));
const nowAt = () => page.evaluate(() => document.querySelector('video').currentTime);
const controlsFit = () => page.evaluate(() => {
    const tops = [...document.querySelectorAll('.player-controls > *')].map((e) => {
        const r = e.getBoundingClientRect();
        return Math.round(r.top + r.height / 2);
    });
    const nav = document.querySelector('.navbar').getBoundingClientRect();
    const ok = new Set(tops).size === 1 && nav.bottom <= window.innerHeight;
    return ok || `줄 ${[...new Set(tops)]}, 다음 아래끝 ${Math.round(nav.bottom)} / 화면 ${window.innerHeight}`;
});
await seekTo(5);
await page.waitForTimeout(200);
await click('1초 앞으로');
await page.waitForTimeout(200);
const plusOne = await nowAt();
await click('1초 뒤로');
await page.waitForTimeout(200);
check('2단계 1초 앞뒤 버튼', Math.abs(plusOne - 6) < 0.05 && Math.abs((await nowAt()) - 5) < 0.05, String(plusOne));
const fit2 = await controlsFit();
check('2단계 조작 버튼 한 줄, 다음 버튼 보임', fit2 === true, String(fit2));
const noOverlap = () => page.evaluate(() => {
    const r = (q) => document.querySelector(q).getBoundingClientRect();
    const stage = r('.player-stage');
    const ok = r('.seek-row').top >= stage.bottom - 1 && r('.player-controls').top >= r('.seek-row').bottom - 1 &&
        (!document.querySelector('.mark-row') || r('.mark-row').top >= r('.player-controls').bottom - 1) && stage.height >= 80;
    return ok || `영상 ${Math.round(stage.height)}px, 조작 ${Math.round(r('.player-controls').bottom)}`;
});
const over2 = await noOverlap();
check('2단계 영상·막대·버튼·시작끝 줄이 겹치지 않음', over2 === true, String(over2));

// 3단계: 직접 가릴 곳
await click('다음 ▶');
await videoReady();
check('3단계도 같은 video 요소', await page.evaluate(() => document.querySelector('video').__mark === 'same'));
check('3단계 시작 위치 = 시작 지점', await page.evaluate(() => Math.abs(document.querySelector('video').currentTime - 3) < 0.05));
await click('1초 앞으로');
await page.waitForTimeout(200);
const maskPlus = await nowAt();
await click('1초 뒤로');
await click('1초 뒤로');
await page.waitForTimeout(200);
check('3단계 1초 앞뒤 버튼, 구간 밖으로 안 나감', Math.abs(maskPlus - 4) < 0.05 && Math.abs((await nowAt()) - 3) < 0.05, String(maskPlus));
const fit3 = await controlsFit();
check('3단계 조작 버튼 한 줄, 다음 버튼 보임', fit3 === true, String(fit3));
const over3 = await noOverlap();
check('3단계 영상·막대·버튼이 겹치지 않음', over3 === true, String(over3));
await page.waitForTimeout(300);
const box = await page.$eval('video', (v) => {
    const r = v.getBoundingClientRect();
    const s = Math.min(r.width / v.videoWidth, r.height / v.videoHeight);
    const w = v.videoWidth * s;
    const h = v.videoHeight * s;
    return {x: r.left + (r.width - w) / 2, y: r.top + (r.height - h) / 2, w, h};
});
async function drag(fx0, fy0, fx1, fy1) {
    await page.mouse.move(box.x + box.w * fx0, box.y + box.h * fy0);
    await page.mouse.down();
    await page.mouse.move(box.x + box.w * (fx0 + fx1) / 2, box.y + box.h * (fy0 + fy1) / 2, {steps: 4});
    await page.mouse.move(box.x + box.w * fx1, box.y + box.h * fy1, {steps: 4});
    await page.mouse.up();
}
await drag(0.1, 0.2, 0.4, 0.5);
await drag(0.9, 0.9, 0.6, 0.7);
await drag(0.5, 0.5, 0.505, 0.505);
check('사각형 2개 목록', (await page.$$('.rect-list li:not(.empty)')).length === 2);
for (let i = 0; i < 9; i++) await drag(0.02 + (i % 5) * 0.12, 0.02 + Math.floor(i / 5) * 0.14, 0.12 + (i % 5) * 0.12, 0.12 + Math.floor(i / 5) * 0.14);
check('최대 10개 제한 안내', (await page.textContent('.guide-line')).includes('10개'));
for (let i = 0; i < 8; i++) await page.getByRole('button', {name: '지우기'}).first().click();
check('지우기 후 2개', (await page.$$('.rect-list li:not(.empty)')).length === 2);

// 직접 가림 시간: 1번을 5~8초만
const item = (i) => page.locator('.rect-list li.rect-item').nth(i);
check('목록은 최근 것이 위', (await item(0).locator('.badge').textContent()) === '2');
check('처음엔 항상 가림, 버튼은 바로 보임(눌린 상태)', (await item(0).textContent()).includes('항상 가림') && await item(0).getByRole('button', {name: '항상 가리기'}).isDisabled());
await seekSrc(5);
await item(0).getByRole('button', {name: '여기서부터'}).click();
await seekSrc(8);
await item(0).getByRole('button', {name: '여기까지'}).click();
check('2번(맨 위) 시간 표시(이어 붙인 시각)', (await item(0).textContent()).includes('00:02.0 ~ 00:05.0'), await item(0).textContent());
check('재생 막대 띠 1개', (await page.$$('.rect-span')).length === 1);
await seekSrc(9);
await item(0).getByRole('button', {name: '여기서부터'}).click();
check('끝보다 뒤에서 여기서부터 → 안내', (await page.textContent('.guide-line')).includes('앞에서 눌러'));
check('잘못 눌러도 시간 그대로', (await item(0).textContent()).includes('00:02.0 ~ 00:05.0'));
await item(1).getByRole('button', {name: '여기까지'}).click();
check('시간을 줄이면 항상 가리기 버튼 켜짐', await item(1).getByRole('button', {name: '항상 가리기'}).isEnabled());
await item(1).getByRole('button', {name: '항상 가리기'}).click();
check('항상 가리기로 되돌림', (await item(1).textContent()).includes('항상 가림') && (await page.$$('.rect-span')).length === 1);
const redIn = (fx0, fy0, fx1, fy1) => page.$eval('.mask-canvas', (c, a) => {
    const r = c.getBoundingClientRect();
    const k = c.width / r.width;
    const x0 = Math.round((a.b.x + a.b.w * a.fx0 - r.left) * k), y0 = Math.round((a.b.y + a.b.h * a.fy0 - r.top) * k);
    const x1 = Math.round((a.b.x + a.b.w * a.fx1 - r.left) * k), y1 = Math.round((a.b.y + a.b.h * a.fy1 - r.top) * k);
    const d = c.getContext('2d').getImageData(x0, y0, x1 - x0, y1 - y0).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 230 && d[i + 1] < 90 && d[i + 2] < 80 && d[i + 3] > 200) n++;
    return n;
}, {b: box, fx0, fy0, fx1, fy1});
// 다시 그려질 때까지 50ms마다 세어 보고 2초 안에 맞으면 그 값을 쓴다(0.1초 고정 대기는 가끔 실패함)
const settleRed = async (ok) => {
    let v;
    for (let i = 0; i < 40; i++) {
        v = [await redIn(0.08, 0.18, 0.42, 0.52), await redIn(0.58, 0.68, 0.92, 0.92)];
        if (ok(v)) break;
        await page.waitForTimeout(50);
    }
    return v;
};
const at9 = await settleRed(([a, b]) => a > 50 && b === 0);
check('9초: 항상 가림(1번)은 보임', at9[0] > 50, String(at9));
check('9초: 5~8초 가림(2번)은 안 보임', at9[1] === 0, String(at9));
await seekSrc(6);
const at6 = await settleRed(([, b]) => b > 50);
check('6초: 2번도 보임', at6[1] > 50, String(at6));
await shot('3-rect-time');

// 움직임 따라가기: 1번(항상 가림, 3초에 그림)을 따라가면 3~6초만, 놓친 뒤쪽 안내, 취소하면 원래대로
await item(1).getByRole('button', {name: '움직임 따라가기'}).click();
await page.waitForTimeout(50);
check('따라가는 동안 목록 버튼 잠김', await item(0).getByRole('button', {name: '지우기'}).isDisabled());
await page.waitForSelector('.rect-list li.rect-item .rect-lost');
const treq = await page.evaluate(() => window.__mock.trackReq);
check('따라가기 요청: 그린 시각·상자·구간', Math.abs(treq.time - 3) < 0.05 && treq.start === 3 && treq.end === 13.5 &&
    Math.abs(treq.rect.x - 0.1) < 0.01, JSON.stringify(treq));
check('따라간 구간 표시', (await item(1).textContent()).includes('00:00.0 ~ 00:03.0 따라감'), await item(1).textContent());
check('놓친 곳 안내', (await item(1).textContent()).includes('00:03.0 뒤는 놓쳤습니다'));
check('따라간 가림은 취소 버튼만', (await item(1).getByRole('button', {name: '따라가기 취소'}).count()) === 1 &&
    (await item(1).getByRole('button', {name: '여기서부터'}).count()) === 0);
check('따라간 구간 띠', (await page.$$('.rect-span')).length === 2);
await shot('3-rect-follow');
await item(1).getByRole('button', {name: '따라가기 취소'}).click();
check('취소하면 항상 가림', (await item(1).textContent()).includes('항상 가림') && (await page.$$('.rect-span')).length === 1);

// 3단계: 자동 가리기
check('자동 전에는 주황 박스 없음', (await orangeCount()) === 0);
await click('사람 얼굴 가리기');
await page.waitForSelector('.auto-panel .progress:not([hidden])');
check('분석 중 다음 잠금', await nextBtn().isDisabled());
await page.waitForSelector('.auto-toggle:not([hidden])');
await page.waitForTimeout(200);
check('분석 요청 구간', await page.evaluate(() => JSON.stringify(window.__mock.analyzeReq.segments) === '[{"start":3,"end":13.5}]'));
check('주황 박스 표시', (await orangeCount()) > 100);
await shot('3-auto-done');
await click('얼굴 가리기 끄기');
await page.waitForTimeout(100);
check('끄면 주황 박스 사라짐', (await orangeCount()) === 0);
await click('얼굴 가리기 켜기');

// 자동 박스 하나 빼기: 끌지 않고 누르기
const clickAt = async (fx, fy) => {
    await page.mouse.move(box.x + box.w * fx, box.y + box.h * fy);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(100);
};
await clickAt(0.45, 0.35);
check('주황 박스 누르면 빠짐', (await orangeCount()) === 0 && (await page.textContent('.guide-line')).includes('뺐습니다'));
check('빼기는 직접 가릴 곳을 늘리지 않음', (await page.$$('.rect-list li:not(.empty)')).length === 2);
await shot('3-excluded');
await clickAt(0.45, 0.35);
check('다시 누르면 되살아남', (await orangeCount()) > 100);
await clickAt(0.45, 0.35);

// 직접 가림이 꽉 차도 주황 박스는 뺄 수 있어야 함
for (let i = 0; i < 8; i++) await drag(0.02, 0.03 + i * 0.07, 0.08, 0.08 + i * 0.07);
check('직접 가림 10개', (await page.$$('.rect-list li:not(.empty)')).length === 10);
await clickAt(0.45, 0.35);
check('꽉 차도 주황 박스 빼기', (await page.textContent('.guide-line')).includes('자동 가림'));
await clickAt(0.45, 0.35);
for (let i = 0; i < 8; i++) await page.getByRole('button', {name: '지우기'}).first().click();
check('직접 가림 2개로 되돌림', (await page.$$('.rect-list li:not(.empty)')).length === 2);

// 3단계: 번호판 가리기(얼굴과 따로 분석, 미리보기는 주황 네모)
const orangeBefore = await orangeCount();
await click('번호판 가리기');
await page.waitForSelector('.auto-panel .progress:not([hidden])');
check('번호판 분석 중 안내', (await page.textContent('.auto-panel .progress')).includes('번호판을 찾는 중'));
check('번호판 분석 중 얼굴 버튼도 잠김', await page.getByRole('button', {name: '얼굴 다시 찾기'}).isDisabled());
await page.waitForSelector('.auto-panel .progress', {state: 'hidden'});
await page.waitForTimeout(200);
check('번호판 분석 요청 종류', await page.evaluate(() => window.__mock.analyzeReq.kind === 'plate'));
const orangeWithPlate = await orangeCount();
check('번호판 주황 네모 추가', orangeWithPlate > orangeBefore + 30, `${orangeBefore} → ${orangeWithPlate}`);
check('번호판 안내 문장', (await page.textContent('.auto-panel')).includes('주황 네모'));
await shot('3-plate');
await click('번호판 가리기 끄기');
await page.waitForTimeout(100);
check('번호판 끄면 얼굴만 남음', Math.abs((await orangeCount()) - orangeBefore) < 30, String(await orangeCount()));

// 3단계: 소리 없애기
check('처음엔 소리 켜짐', await page.evaluate(() => document.querySelector('video').muted === false));
await click('소리 없애기');
check('소리 없애기 → 미리보기 음소거', await page.evaluate(() => document.querySelector('video').muted === true));
check('버튼이 되살리기로 바뀜', (await page.getByRole('button', {name: '소리 되살리기'}).count()) === 1);
await shot('3-mute');

// 4단계
await click('다음 ▶');
check('4단계에서는 음소거 해제', await page.evaluate(() => !document.querySelector('video') || document.querySelector('video').muted === false));
check('4단계 다음 버튼 숨김', await nextBtn().isHidden());
const summary = await page.textContent('.summary');
check('요약에 자동 가림', summary.includes('사람 얼굴'));
check('요약에 소리 없앰', summary.includes('없앰'));
check('기본 파일 이름', (await page.inputValue('.name-input')) === '운전강의_20260928_1405');
await page.fill('.name-input', '교차로 사고 영상');
await click('저장 위치 바꾸기');
await page.waitForFunction(() => document.querySelector('.folder-path')?.textContent.includes('강의영상'));
check('저장 위치 바꾸기 표시', true);
const visibleButtons = () => page.$$eval('.save-actions button:not([hidden])', (bs) => bs.map((b) => b.textContent).join('|'));
check('저장 전 버튼', (await visibleButtons()) === '저장하기|새 영상 편집하기', await visibleButtons());
await click('새 영상 편집하기');
await page.waitForSelector('.modal');
check('저장 전 새 영상: 확인 창 안내', (await page.textContent('.modal')).includes('아직 이 영상을 저장하지 않았습니다'));
check('확인 창 처음 초점은 계속 편집하기', await page.evaluate(() => document.activeElement?.textContent === '계속 편집하기'));
await shot('4-confirm-unsaved');
await page.keyboard.press('Escape');
await page.waitForTimeout(100);
check('Esc로 취소하면 4단계 그대로', (await page.$('.modal')) === null && (await page.textContent('.step-label')).includes('4 / 4'));
check('취소해도 영상 안 닫음', await page.evaluate(() => window.__mock.closed === 0));
await click('저장하기');
await page.waitForTimeout(250);
check('저장 중 이전 잠금', await page.getByRole('button', {name: '◀ 이전'}).isDisabled());
await page.waitForSelector('.done-card:not([hidden])');
await shot('4-done');
const req = await page.evaluate(() => window.__mock.exportReq);
const near = (a, b) => Math.abs(a - b) < 0.01;
check('저장 요청 파일 이름', req.fileName === '교차로 사고 영상', req.fileName);
check('저장 요청 자동 가림', JSON.stringify(req.auto) === '["face"]', JSON.stringify(req.auto));
check('저장 요청 무음', req.mute === true, String(req.mute));
check('저장 요청 뺀 트랙', JSON.stringify(req.exclude) === '{"face":[1]}', JSON.stringify(req.exclude));
check('저장 요청 구간', JSON.stringify(req.segments) === '[{"start":3,"end":13.5}]', JSON.stringify(req.segments));
check('사각형 1 비율', near(req.rects[0].x, 0.1) && near(req.rects[0].y, 0.2) && near(req.rects[0].w, 0.3) && near(req.rects[0].h, 0.3), JSON.stringify(req.rects[0]));
check('사각형 2 비율(역방향 드래그)', near(req.rects[1].x, 0.6) && near(req.rects[1].y, 0.7) && near(req.rects[1].w, 0.3) && near(req.rects[1].h, 0.2), JSON.stringify(req.rects[1]));
check('사각형 개수', req.rects.length === 2);
check('사각형 2 시간 5~8초', req.rects[1].start === 5 && req.rects[1].end === 8, JSON.stringify(req.rects[1]));
check('사각형 1 시간은 구간 전체', req.rects[0].start === 3 && req.rects[0].end === 13.5, JSON.stringify(req.rects[0]));
check('따라가기 취소한 가림은 추적 번호 없음', req.rects[0].track === 0 && req.rects[1].track === 0, JSON.stringify(req.rects));
check('완료 안내에 폴더·이름', (await page.textContent('.done-card')).includes('D:\\강의영상') &&
    (await page.textContent('.done-card')).includes('교차로 사고 영상.mp4'));
check('처음 저장은 덮어쓰기 아님', req.overwrite === false, String(req.overwrite));
check('저장 후 버튼 순서', (await visibleButtons()) === '저장 폴더 열기|다시 저장하기|새 영상 편집하기', await visibleButtons());
check('저장 직후 안내: 바뀐 내용 없음', (await page.textContent('.done-card')).includes('바뀐 내용이 없습니다'));

// 저장 후 이전 → 영상·가림·무음 유지
await click('◀ 이전');
await videoReady();
check('저장 후 이전: 같은 video', await page.evaluate(() => document.querySelector('video').__mark === 'same'));
check('저장 후 이전: 가림 유지', (await page.$$('.rect-list li:not(.empty)')).length === 2);
check('저장 후 이전: 무음 유지', await page.evaluate(() => document.querySelector('video').muted === true));
check('영상 파일 재요청 없음', videoRequests === 0, `요청 ${videoRequests}회`);
check('CloseVideo 아직 안 부름', await page.evaluate(() => window.__mock.closed === 0));

// 구간을 줄이면 다시 분석하지 않고, 늘리면 늘어난 부분만 이어서 분석하며 뺀 트랙은 그대로
const countBefore = await page.evaluate(() => window.__mock.analyzeCount);
await click('◀ 이전');
await videoReady();
await seekTo(4);
await page.waitForTimeout(200);
await click('여기서 시작');
await click('다음 ▶');
await page.waitForTimeout(300);
check('구간 줄이면 자동 결과 유지', (await page.$('.auto-toggle:not([hidden])')) !== null);
check('구간 줄이면 다시 분석 안 함', (await page.evaluate(() => window.__mock.analyzeCount)) === countBefore);
await click('◀ 이전');
await videoReady();
await seekTo(2);
await page.waitForTimeout(200);
await click('여기서 시작');
await click('다음 ▶');
await page.waitForSelector('.auto-panel .progress:not([hidden])');
check('구간 늘리면 자동으로 이어서 분석', await nextBtn().isDisabled());
await page.waitForSelector('.auto-panel .progress', {state: 'hidden'});
await page.waitForTimeout(200);
const resumeReq = await page.evaluate(() => window.__mock.analyzeReq);
check('이어서 분석은 fresh 아님', resumeReq.fresh === false && resumeReq.segments[0].start === 2, JSON.stringify(resumeReq));
check('이어서 분석 안내', (await page.textContent('.guide-line')).includes('빼 둔 곳은 그대로'));
check('늘어난 부분만 한 번 분석', (await page.evaluate(() => window.__mock.analyzeCount)) === countBefore + 1);
// 꺼 둔 채로 구간을 늘리면 분석하지 않고, 다시 켤 때 이어서 분석
await click('얼굴 가리기 끄기');
await click('◀ 이전');
await videoReady();
await seekTo(1);
await page.waitForTimeout(200);
await click('여기서 시작');
await click('다음 ▶');
await page.waitForTimeout(300);
check('꺼 둔 종류는 이어서 분석 안 함', (await page.evaluate(() => window.__mock.analyzeCount)) === countBefore + 1);
await click('얼굴 가리기 켜기');
await page.waitForSelector('.auto-panel .progress', {state: 'hidden'});
await page.waitForTimeout(200);
check('다시 켜면 이어서 분석', (await page.evaluate(() => window.__mock.analyzeCount)) === countBefore + 2);
await click('다음 ▶');
await page.waitForTimeout(200);
check('저장 단계로 넘어감', (await page.$('.name-input')) !== null);
await page.waitForFunction(() => document.querySelector('.name-input')?.value !== '');
check('이전 후 돌아와도 파일 이름 유지', (await page.inputValue('.name-input')) === '교차로 사고 영상');
check('돌아와도 완료 카드 유지', await page.isVisible('.done-card'));
check('돌아와도 다시 저장하기 버튼', (await visibleButtons()) === '저장 폴더 열기|다시 저장하기|새 영상 편집하기', await visibleButtons());
check('바뀐 내용 안내', (await page.textContent('.done-card')).includes('저장한 뒤 바뀐 내용이 있습니다'));
check('버튼 줄이 화면 안(이전 막대 위)', await page.evaluate(() =>
    document.querySelector('.save-actions').getBoundingClientRect().bottom <= document.querySelector('.navbar').getBoundingClientRect().top));
await shot('4-changed');
const exportCount = () => page.evaluate(() => window.__mock.exportCount);
const before = await exportCount();
await click('다시 저장하기');
await page.waitForSelector('.modal');
check('바뀐 뒤 다시 저장: 덮어쓰기 확인 창', (await page.textContent('.modal-title')) === '같은 파일로 덮어쓰시겠습니까?');
await shot('4-overwrite');
await page.locator('.modal').getByRole('button', {name: '취소', exact: true}).click();
await page.waitForTimeout(150);
check('취소하면 저장 안 함', (await exportCount()) === before && (await page.$('.modal')) === null);
await click('다시 저장하기');
await page.locator('.modal').getByRole('button', {name: '확인', exact: true}).click();
await page.waitForFunction((n) => window.__mock.exportCount === n + 1, before);
await page.waitForSelector('.done-card:not([hidden])');
check('확인하면 덮어쓰기로 저장', (await page.evaluate(() => window.__mock.exportReq.overwrite)) === true);
check('다시 저장 후 바뀐 내용 없음', (await page.textContent('.done-card')).includes('바뀐 내용이 없습니다'));
await click('다시 저장하기');
await page.waitForTimeout(300);
check('바뀐 것 없으면 아무 일도 안 함', (await page.$('.modal')) === null && (await exportCount()) === before + 1 &&
    !(await page.isVisible('.auto-panel .progress, .progress:not([hidden])')));
await page.fill('.name-input', '교차로 사고 영상 수정본');
check('이름 바꾸면 새 파일 안내', (await page.textContent('.done-card')).includes('새 파일로 저장합니다'));
await click('다시 저장하기');
await page.waitForFunction((n) => window.__mock.exportCount === n + 2, before);
await page.waitForSelector('.done-card:not([hidden])');
check('이름 바꾸면 묻지 않고 새 파일로', (await page.evaluate(() => window.__mock.exportReq.overwrite)) === false &&
    (await page.textContent('.done-card')).includes('수정본.mp4'));
const req2 = await page.evaluate(() => window.__mock.exportReq);
check('구간 바꾼 뒤에도 뺀 트랙 유지', JSON.stringify(req2.exclude) === '{"face":[1]}' && req2.segments[0].start === 1, JSON.stringify(req2));
await page.evaluate(() => { window.__mock.exportReq = null; });
await page.focus('.name-input');
await page.keyboard.press('Enter');
await page.waitForTimeout(300);
check('완료 뒤 Enter로 중복 저장 안 함', await page.evaluate(() => window.__mock.exportReq === null));

// 구간을 다시 잘라 직접 가림(2번, 5~8초)이 구간 밖이 되면, 누른 쪽만 새로 정해 되살릴 수 있어야 함
await click('◀ 이전');
await click('◀ 이전');
await videoReady();
await seekTo(9);
await page.waitForTimeout(200);
await click('여기서 시작');
await click('다음 ▶');
await page.waitForTimeout(300);
check('구간 밖 가림 안내', (await item(0).textContent()).includes('자른 구간 밖'));
await seekSrc(10);
await item(0).getByRole('button', {name: '여기서부터'}).click();
check('구간 밖 가림도 여기서부터로 되살림', (await item(0).textContent()).includes('00:01.0 ~ 00:04.5'), await item(0).textContent());
await click('◀ 이전');
await videoReady();
await seekTo(1);
await page.waitForTimeout(200);
await click('여기서 시작');
await click('다음 ▶');
await page.waitForTimeout(300);
await seekSrc(5);
await item(0).getByRole('button', {name: '여기서부터'}).click();
await seekSrc(8);
await item(0).getByRole('button', {name: '여기까지'}).click();
check('2번 가림 5~8초로 되돌림', (await item(0).textContent()).includes('00:04.0 ~ 00:07.0'), await item(0).textContent());
await click('다음 ▶');
await page.waitForSelector('.name-input');
await page.waitForTimeout(200);

// 여러 구간 이어 붙이기: 넣기·합치기·시간 순서·고치기, 3단계 이어 붙인 시각, 분석·저장 요청 순서
await click('◀ 이전');
await click('◀ 이전');
await videoReady();
const segTimes = () => page.$$eval('.seg-item .seg-time', (els) => els.map((e) => e.textContent).join(' | '));
const pick = async (a, b) => {
    await seekTo(a);
    await page.waitForTimeout(150);
    await click('여기서 시작');
    await seekTo(b);
    await page.waitForTimeout(150);
    await click('여기서 끝');
};
await pick(2, 5);
await click('＋ 이 구간 넣기');
check('구간 넣기 → 목록 1개', (await segTimes()) === '00:02.0 ~ 00:05.0', await segTimes());
await pick(12, 15);
check('넣기 전 안내', (await page.textContent('.guide-line')).includes('"이 구간 넣기"를 누르세요'), await page.textContent('.guide-line'));
await click('＋ 이 구간 넣기');
await pick(4, 7);
await click('＋ 이 구간 넣기');
check('겹치는 구간은 합침', (await segTimes()) === '00:02.0 ~ 00:07.0 | 00:12.0 ~ 00:15.0', await segTimes());
check('합쳤다는 안내', (await page.textContent('.guide-line')).includes('하나로 합쳤습니다'));
check('재생 막대 구간 띠 2개', (await page.$$('.seg-band')).length === 2);
const seg = (i) => page.locator('.seg-item').nth(i);
check('순서 바꾸기 버튼 없음', (await page.getByRole('button', {name: /위로|아래로/}).count()) === 0);
check('구간 글자와 버튼이 겹치지 않음', await page.evaluate(() => [...document.querySelectorAll('.seg-item')].every((li) => {
    const text = li.querySelector('.seg-time').getBoundingClientRect();
    const btns = li.querySelector('.seg-actions').getBoundingClientRect();
    return text.bottom <= btns.top && text.right <= li.getBoundingClientRect().right;
})));
await seg(0).getByRole('button', {name: '고치기'}).click();
check('고치기 → 고친 구간 넣기', (await page.$$('.seg-item.editing')).length === 1 &&
    (await page.getByRole('button', {name: '고친 구간 넣기', exact: true}).count()) === 1);
await seekTo(8);
await page.waitForTimeout(150);
await click('여기서 끝');
await click('고친 구간 넣기');
check('고친 구간 반영', (await segTimes()) === '00:02.0 ~ 00:08.0 | 00:12.0 ~ 00:15.0', await segTimes());
await shot('2-segments');
await click('▶ 이어서 보기');
await page.waitForTimeout(400);
check('이어서 보기는 1번 구간부터 재생', await page.evaluate(() => {
    const v = document.querySelector('video');
    return !v.paused && v.currentTime >= 2 && v.currentTime < 8;
}));
await click('멈춤');

await click('다음 ▶');
await videoReady();
await page.waitForTimeout(300);
check('3단계 길이는 이어 붙인 길이', (await page.textContent('.clock')).endsWith('00:09.0'), await page.textContent('.clock'));
check('구간 경계 세로선', (await page.$$('.seg-cut')).length === 1);
check('3단계 처음은 1번 구간 시작', Math.abs((await nowAt()) - 2) < 0.05, String(await nowAt()));
await seekTo(7);
await page.waitForTimeout(150);
check('이어 붙인 7초 → 원본 13초', Math.abs((await nowAt()) - 13) < 0.05, String(await nowAt()));
await page.waitForSelector('.auto-panel .progress', {state: 'hidden'});
const segReq = await page.evaluate(() => window.__mock.analyzeReq);
check('분석 요청은 구간 순서대로', JSON.stringify(segReq.segments) === '[{"start":2,"end":8},{"start":12,"end":15}]', JSON.stringify(segReq));
check('2번 가림(5~8초)은 이어 붙인 시각', (await item(0).textContent()).includes('00:03.0 ~ 00:06.0'), await item(0).textContent());
await seekTo(5.7);
await page.waitForTimeout(150);
await click('재생');
await page.waitForFunction(() => document.querySelector('video').currentTime >= 12, null, {timeout: 3000}).catch(() => {});
check('구간 끝에서 다음 구간으로 넘어감', await page.evaluate(() => {
    const t = document.querySelector('video').currentTime;
    return t >= 12 && t < 13;
}), String(await nowAt()));
await click('멈춤');
await shot('3-segments');

await click('다음 ▶');
await page.waitForSelector('.name-input');
check('저장 요약: 이어 붙인 구간', (await page.textContent('.summary')).includes('2개 구간을 이어 붙임 (모두 9.0초)'));
check('직접 가린 곳은 가림 수(조각 수 아님)', (await page.textContent('.summary')).includes('2곳'), await page.textContent('.summary'));
await click('다시 저장하기');
await page.locator('.modal').getByRole('button', {name: '확인', exact: true}).click();
await page.waitForSelector('.done-card:not([hidden])');
const segExport = await page.evaluate(() => window.__mock.exportReq);
check('저장 요청 구간 순서', JSON.stringify(segExport.segments) === '[{"start":2,"end":8},{"start":12,"end":15}]', JSON.stringify(segExport.segments));
check('항상 가림은 구간마다, 시간 가림은 그 조각만', segExport.rects.length === 3 &&
    segExport.rects.some((r) => r.start === 5 && r.end === 8) &&
    segExport.rects.some((r) => r.start === 12 && r.end === 15) && segExport.rects.some((r) => r.start === 2 && r.end === 8),
JSON.stringify(segExport.rects.map((r) => [r.start, r.end])));

// 새 영상 편집하기: 확인 창에서 계속 편집하기 → 그대로, 새 영상 편집하기 → 처음으로
await click('새 영상 편집하기');
await page.waitForSelector('.modal');
check('저장 후 새 영상: 파일은 남는다는 안내', (await page.textContent('.modal')).includes('저장한 영상 파일은 그대로'));
await shot('4-confirm-saved');
await page.locator('.modal').getByRole('button', {name: '계속 편집하기', exact: true}).click();
await page.waitForTimeout(100);
check('계속 편집하기는 4단계 그대로', (await page.$('.modal')) === null && (await page.textContent('.step-label')).includes('4 / 4'));
await click('새 영상 편집하기');
await page.locator('.modal').getByRole('button', {name: '새 영상 편집하기', exact: true}).click();
await page.waitForTimeout(200);
check('처음으로 돌아감', (await page.textContent('.step-label')).includes('1 / 4'));
check('새 영상 편집하기 → CloseVideo', await page.evaluate(() => window.__mock.closed === 1));
check('불러온 영상 표시 없음', await page.$eval('.loaded-card', (e) => e.hidden));

// 최근 받은 영상: 버튼 → 목록 창(7일 안 전부), 줄을 누르면 다시 받지 않고 열기
check('최근 받은 영상 버튼이 화면 안', await page.evaluate(() => {
    const b = [...document.querySelectorAll('.panel.subtle button')].find((x) => x.textContent === '최근 받은 영상');
    return !!b && b.getBoundingClientRect().bottom <= document.querySelector('.navbar').getBoundingClientRect().top;
}));
await click('최근 받은 영상');
await page.waitForSelector('.modal .pick-item');
const recentTexts = await page.$$eval('.modal .pick-item', (bs) => bs.map((b) => b.textContent));
check('목록 창에 7일 안 영상 전부', recentTexts.length === 5, String(recentTexts.length));
check('줄에 제목·길이·받은 때', recentTexts[0].includes('최근 영상 1') && recentTexts[0].includes('길이 1분 0초') && recentTexts[0].includes('오늘') &&
    recentTexts[1].includes('어제'), recentTexts.join(' / '));
check('목록 창 처음 초점은 첫 줄', await page.evaluate(() => document.activeElement?.classList.contains('pick-item')));
await shot('1-recent');
await page.keyboard.press('Escape');
await page.waitForTimeout(100);
check('Esc로 닫으면 아무것도 안 엶', (await page.$('.modal')) === null && (await page.evaluate(() => window.__mock.openRecentId)) === undefined);
await click('최근 받은 영상');
await page.locator('.modal .pick-item').first().click();
await page.waitForSelector('.loaded-card:not([hidden])');
check('최근 영상 열기 요청 id', (await page.evaluate(() => window.__mock.openRecentId)) === '20260920-120000');
check('다시 받지 않았다는 안내', (await page.textContent('.loaded-card')).includes('다시 받지 않았습니다'));
check('최근 영상 연 뒤 다음 열림', !(await nextBtn().isDisabled()));
await page.evaluate(() => { window.__mock.recent = []; });
await click('최근 받은 영상');
await page.waitForSelector('.modal');
check('받은 영상이 없으면 안내', (await page.textContent('.modal')).includes('7일 안에 받은 영상이 없습니다'));
await click('닫기');

console.log(results.join('\n'));
const errors = logs.filter((l) => l.includes('pageerror') || (l.startsWith('[error]') && !l.includes('404')));
if (errors.length) console.log('브라우저 오류:\n' + errors.join('\n'));
const failed = results.filter((r) => r.startsWith('FAIL')).length + errors.length;
console.log(`${VIDEO}: 통과 ${results.length - failed}/${results.length}`);
await browser.close();
server.close();
process.exit(failed ? 1 : 0);

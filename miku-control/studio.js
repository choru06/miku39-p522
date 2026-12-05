const $ = (id) => document.getElementById(id);
const bridge = window.miku;
const clone = (value) => structuredClone(value);
const fields = ['dpi', 'activeDpi', 'polling', 'lighting'];
const pollingRates = [125, 250, 500, 1000];
const lightingModes = { off: '끄기', static: '단색', breathing: '숨쉬기', spectrum: '색상 순환', reactive: '클릭 반응', battery: '배터리 상태' };
const studio = {
  devices: [],
  selected: null,
  editingDpi: 0,
  baseline: {},
  draft: {},
  caps: {},
  view: 'performance',
  busy: false,
  preview: !bridge,
  presets: [],
};
const sample = {
  dpi: [400, 800, 1600, 3200],
  activeDpi: 1600,
  activeDpiIndex: 2,
  polling: 1000,
  lighting: { mode: 'static', color: '#74efcf', brightness: 60 },
  profile: 1,
};

const productArt = [
  'https://dlcdnwebimgs.asus.com/files/media/58a41403-9e9c-4744-8f8d-79a7a27c0db4/v1/img/tuf-gaming-mini-wireless-mouse.png',
  'https://dlcdnwebimgs.asus.com/gain/5fe9111a-e9ca-419e-8aeb-97e1f2d0cf21/w692',
  'https://dlcdnwebimgs.asus.com/gain/02d735c8-720e-4372-bc6e-d9f882959833/w328',
  'https://dlcdnwebimgs.asus.com/gain/cdb96cb8-60df-4372-bb2f-575a4e61eac1/w328',
];
const angleNames = ['사선', '상단', '측면', '정면'];
let currentAngle = 0;
let angleRequest = 0;
const art = $('official-art');
art.addEventListener('load', () => {
  art.hidden = false;
  const angle = $('angle');
  const nextView = '제품 사진 ' + angleNames[(currentAngle + 1) % productArt.length] + ' 보기';
  angle.hidden = false;
  angle.title = nextView;
  angle.setAttribute('aria-label', nextView);
});
art.addEventListener('error', () => { art.hidden = true; $('angle').hidden = true; });
$('angle').addEventListener('click', async () => {
  const request = ++angleRequest;
  for (let offset = 1; offset < productArt.length; offset++) {
    const index = (currentAngle + offset) % productArt.length;
    const next = new Image();
    next.referrerPolicy = 'no-referrer';
    next.src = productArt[index];
    try { await next.decode(); } catch { continue; }
    if (request !== angleRequest) return;
    currentAngle = index;
    art.src = productArt[index];
    return;
  }
});
for (const img of document.querySelectorAll('.official-background, .official-illustration')) {
  const onError = () => { img.hidden = true; };
  img.addEventListener('error', onError);
  if (img.complete && !img.naturalWidth) onError();
}
art.src = productArt[currentAngle];

const campaign = 'https://www.asus.com/event/TUFGamingxHatsuneMiku/v1';
const mouseIllustration = document.querySelector('.wallpaper-miku').src;
const wallpaperChoice = $('wallpaper-choice');
const wallpaperPhoto = $('wallpaper-photo');
const wallpaperMiku = document.querySelector('.wallpaper-miku');
const wallpaperStatus = $('wallpaper-status');
let wallpaperRequest = 0;
let currentWallpaper = 'mouse';

async function setWallpaper(choice) {
  const request = ++wallpaperRequest;
  const gallery = /^gallery-([1-9])$/.exec(choice);
  const photo = choice === 'film' || Boolean(gallery);
  const src = gallery ? campaign + '/img/gallery/gallery-' + gallery[1] + '.jpg' :
    choice === 'film' ? campaign + '/video/miku.jpg' :
      choice === 'campaign' ? campaign + '/img/hatsune-miku.png' : mouseIllustration;
  const next = new Image();
  next.referrerPolicy = 'no-referrer';
  next.src = src;
  try {
    await next.decode();
  } catch {
    if (request === wallpaperRequest) {
      wallpaperChoice.value = currentWallpaper;
      wallpaperStatus.textContent = 'ASUS 이미지를 불러오지 못했어요.';
    }
    return;
  }
  if (request !== wallpaperRequest) return;
  const target = photo ? wallpaperPhoto : wallpaperMiku;
  target.src = src;
  wallpaperMiku.hidden = photo;
  wallpaperPhoto.hidden = !photo;
  currentWallpaper = choice;
  wallpaperChoice.value = choice;
  document.querySelector('.wallpaper').dataset.art = photo ? 'photo' : choice;
  wallpaperStatus.textContent = '';
  try { localStorage.setItem('miku-wallpaper', choice); } catch { /* The art picker still works without storage. */ }
}

wallpaperChoice.addEventListener('change', () => setWallpaper(wallpaperChoice.value));
try {
  const savedChoice = localStorage.getItem('miku-wallpaper');
  if (savedChoice && savedChoice !== 'mouse' && [...wallpaperChoice.options].some((option) => option.value === savedChoice)) {
    wallpaperChoice.value = savedChoice;
    setWallpaper(savedChoice);
  }
} catch { /* Use the built-in theme when storage is unavailable. */ }

function notice(text, tone = '') {
  $('notice').textContent = text;
  $('notice').dataset.tone = tone;
}

function signal(text, state) {
  $('connection').textContent = text;
  $('connection').dataset.state = state;
}

function writable(key) {
  if (studio.preview) return true;
  if (key === 'activeDpi') return writable('dpi') && Boolean(studio.baseline.dpi?.length);
  return studio.caps[key] === true || studio.caps[key]?.write === true;
}

function settingsOf(deviceState) {
  return Object.fromEntries(fields.filter((key) => deviceState[key] != null).map((key) => [key, clone(deviceState[key])]));
}

function changes() {
  return Object.fromEntries(fields.filter((key) =>
    writable(key) && studio.draft[key] !== undefined &&
    JSON.stringify(studio.baseline[key]) !== JSON.stringify(studio.draft[key]))
    .map((key) => [key, studio.draft[key]]));
}

function dpiLimits() {
  const { min = 100, max = 12000, step = 100 } = studio.caps.dpi?.limits ?? {};
  return { min, max, step };
}

function validDpi(value) {
  const { min, max, step } = dpiLimits();
  return Number.isInteger(value) && value >= min && value <= max && (value - min) % step === 0;
}

function renderFooter() {
  const delta = changes();
  const dirty = Object.keys(delta).length;
  const invalid = studio.draft.dpi?.some((value) => !validDpi(value));
  const needsStage = Object.hasOwn(delta, 'dpi') && !Number.isInteger(studio.draft.activeDpi);
  document.querySelector('.actions').dataset.dirty = String(Boolean(dirty));
  $('draft-status').lastChild.textContent = needsStage ? ' 적용할 DPI 단계 선택 필요' :
    invalid ? ' DPI 값 확인 필요' : dirty ? ' 적용 대기 · ' + dirty + '개 항목' : ' 변경 없음';
  $('discard').disabled = !dirty || studio.busy;
  $('apply').disabled = invalid || needsStage || !dirty || studio.busy || (!studio.preview && !studio.selected);
  $('apply').firstChild.textContent = studio.preview ? '미리보기 적용' : '마우스에 적용';
  $('refresh').disabled = studio.busy || !bridge;
  $('preview').disabled = studio.busy || !bridge;
  $('devices').disabled = studio.busy || studio.preview || studio.devices.length < 2;
  $('preview').setAttribute('aria-pressed', String(studio.preview));
  $('preview').textContent = studio.preview ? '미리보기 종료' : '미리보기 모드';
  $('save-preset').querySelector('button').disabled = studio.busy || invalid || !Object.keys(studio.draft).length;
}

function renderSettings(deviceState) {
  $('transport').textContent = studio.preview ? '미리보기' : studio.selected?.transport ?? '—';
  $('firmware').textContent = deviceState.firmware ?? '—';
  $('profile').textContent = deviceState.profile == null ? '—' : String(deviceState.profile).padStart(2, '0');
  $('live-dpi').textContent = Number.isFinite(deviceState.activeDpi) ? deviceState.activeDpi.toLocaleString('ko-KR') : '—';
  drawEditors(deviceState);
}

function drawEditors(deviceState = studio.deviceState ?? {}) {
  const dpis = studio.draft.dpi;
  const dpiList = $('dpi-list');
  dpiList.replaceChildren();
  const { min, max, step } = dpiLimits();
  const count = dpis?.length ?? 0;
  if (studio.editingDpi >= count) studio.editingDpi = 0;
  for (let i = 0; i < count; i++) {
    const label = document.createElement('label');
    label.className = 'slot';
    label.dataset.active = String(
      Number.isInteger(deviceState.activeDpiIndex) ? deviceState.activeDpiIndex === i :
        dpis.filter((value) => value === deviceState.activeDpi).length === 1 && studio.baseline.dpi?.[i] === deviceState.activeDpi);
    const desc = document.createElement('span');
    desc.textContent = '단계 ' + (i + 1) + (label.dataset.active === 'true' ? ' · 사용 중' : '');
    const input = document.createElement('input');
    input.type = 'number';
    input.min = min;
    input.max = max;
    input.step = step;
    input.inputMode = 'numeric';
    input.value = dpis[i];
    input.setAttribute('aria-describedby', 'dpi-hint');
    input.setAttribute('aria-invalid', String(!validDpi(dpis[i])));
    input.addEventListener('focus', () => { studio.editingDpi = i; syncDpiSlider(); });
    input.addEventListener('input', () => {
      studio.draft.dpi[i] = input.valueAsNumber;
      input.setAttribute('aria-invalid', String(!validDpi(studio.draft.dpi[i])));
      syncDpiSlider();
      renderFooter();
    });
    label.append(desc, input);
    dpiList.append(label);
  }
  $('dpi-fields').disabled = studio.busy || !writable('dpi');
  syncDpiSlider();
  const showStage = count > 0 && writable('activeDpi');
  $('current-stage-label').hidden = !showStage;
  if (showStage) {
    const stageSelect = $('current-stage');
    const unset = new Option('단계 선택', '');
    unset.disabled = true;
    stageSelect.replaceChildren(unset, ...dpis.map((_, i) => new Option('단계 ' + (i + 1), i)));
    stageSelect.value = studio.draft.activeDpi ?? '';
  }
  $('dpi-hint').textContent = count
    ? writable('dpi') ? min.toLocaleString('ko-KR') + '–' + max.toLocaleString('ko-KR') + ' DPI · ' + step + ' 단위'
      : '마우스에 저장된 값 · 읽기 전용'
    : '장치에서 DPI 단계를 읽으면 여기에 표시돼요.';

  const pollList = $('poll-list');
  pollList.replaceChildren();
  const rates = studio.caps.polling?.options ?? pollingRates;
  if (studio.draft.polling != null) {
    for (const rate of rates) {
      const label = document.createElement('label');
      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = 'pollrate';
      radio.value = rate;
      radio.checked = rate === studio.draft.polling;
      radio.addEventListener('change', () => { studio.draft.polling = rate; renderFooter(); });
      label.append(radio, document.createTextNode(rate.toLocaleString('ko-KR') + ' Hz'));
      pollList.append(label);
    }
  }
  $('polling-fields').disabled = studio.busy || !writable('polling');
  $('poll-hint').textContent = studio.draft.polling == null ? '폴링률을 읽을 수 없어요.' :
    writable('polling') ? '' : '마우스에 저장된 값 · 읽기 전용';

  const light = studio.draft.lighting;
  $('light-fields').hidden = !light;
  $('light-fields').disabled = studio.busy || !writable('lighting');
  if (light) {
    const modes = studio.caps.lighting?.modes ?? (studio.preview ? Object.keys(lightingModes) : [light.mode]);
    $('light-mode').replaceChildren();
    for (const mode of new Set([...modes, light.mode])) {
      $('light-mode').add(new Option(lightingModes[mode] ?? mode, mode));
    }
    $('light-mode').value = light.mode;
    $('light-color').value = light.color ?? '#74efcf';
    $('light-brightness').value = light.brightness ?? 0;
    syncLightInputs();
  }
  $('light-hint').textContent = !light ? '이 연결에서 LED 설정을 읽을 수 없어요.' :
    writable('lighting') ? '' : '마우스에 저장된 값 · 읽기 전용';
  renderFooter();
}

function syncDpiSlider() {
  const slider = $('dpi-slider');
  const dpis = studio.draft.dpi;
  const stage = studio.editingDpi;
  const visible = Boolean(dpis?.length && writable('dpi'));
  $('dpi-slider-label').hidden = !visible;
  if (!visible) return;
  const { min, max, step } = dpiLimits();
  slider.min = min;
  slider.max = max;
  slider.step = step;
  slider.value = validDpi(dpis[stage]) ? dpis[stage] : min;
  $('dpi-slider-title').textContent = '단계 ' + (stage + 1);
  $('dpi-slider-out').value = validDpi(dpis[stage]) ? Number(slider.value).toLocaleString('ko-KR') + ' DPI' : '—';
  for (const [i, slot] of [...$('dpi-list').children].entries()) slot.dataset.editing = String(i === stage);
}

$('dpi-slider').addEventListener('input', (event) => {
  const i = studio.editingDpi;
  const value = event.target.valueAsNumber;
  studio.draft.dpi[i] = value;
  const input = $('dpi-list').children[i].querySelector('input');
  input.value = value;
  input.setAttribute('aria-invalid', 'false');
  syncDpiSlider();
  renderFooter();
});
$('current-stage').addEventListener('change', (event) => {
  studio.draft.activeDpi = Number(event.target.value);
  renderFooter();
});

function syncLightInputs() {
  const light = studio.draft.lighting;
  const dims = $('light-brightness');
  $('brightness-out').value = dims.value + '%';
  dims.disabled = light.mode === 'off' || light.brightness == null || studio.caps.lighting?.brightness === false;
  $('light-color').disabled = !['static', 'breathing', 'reactive'].includes(light.mode) || light.color == null || studio.caps.lighting?.color === false;
}

for (const [id, key, event] of [['light-mode', 'mode', 'change'], ['light-color', 'color', 'input'], ['light-brightness', 'brightness', 'input']]) {
  $(id).addEventListener(event, (e) => {
    studio.draft.lighting[key] = key === 'brightness' ? Number(e.target.value) : e.target.value;
    syncLightInputs();
    renderFooter();
  });
}

function loadState(state) {
  studio.deviceState = state;
  studio.baseline = settingsOf({ ...state, activeDpi: state.activeDpiIndex });
  studio.draft = clone(studio.baseline);
  studio.caps = state.capabilities ?? {};
  const current = state.activeDpiIndex ?? state.dpi?.indexOf(state.activeDpi);
  studio.editingDpi = Number.isInteger(current) && current >= 0 ? current : 0;
  renderSettings(state);
}

function usePreview() {
  studio.preview = true;
  studio.selected = null;
  $('devices').replaceChildren(new Option('P522 · 미리보기'));
  signal('미리보기', 'preview');
  notice('미리보기 중 · 설정은 마우스에 전송되지 않아요');
  loadState(sample);
}

function canReload() {
  return !Object.keys(changes()).length || window.confirm('아직 적용하지 않은 변경이 있어요. 변경을 버리고 계속할까요?');
}

async function refresh(deviceId) {
  if (!bridge || studio.busy) return;
  studio.busy = true;
  studio.preview = false;
  signal('연결 확인 중', 'idle');
  notice('P522 장치와 설정을 확인하는 중…');
  drawEditors();
  try {
    studio.devices = [];
    studio.selected = null;
    const scanned = await bridge.scan();
    studio.devices = scanned.devices ?? [];
    const select = $('devices');
    select.replaceChildren();
    for (const device of studio.devices) select.add(new Option(device.name + ' · ' + device.transport, device.id));
    studio.selected = studio.devices.find((device) => device.id === deviceId) ?? studio.devices[0] ?? null;
    if (!studio.selected) {
      select.add(new Option('P522 연결 대기'));
      signal('연결 대기', scanned.error ? 'error' : 'idle');
      notice(scanned.error ?? '마우스를 USB로 연결한 뒤 새로 고침을 눌러 주세요.', scanned.error ? 'error' : '');
      loadState({});
      return;
    }
    select.value = studio.selected.id;
    const data = await bridge.read(studio.selected.id);
    loadState(data);
    signal('연결됨', 'ready');
    notice(data.warning ?? '');
  } catch (error) {
    loadState({});
    if (!studio.selected) $('devices').replaceChildren(new Option('P522 연결 대기'));
    signal('읽기 실패', 'error');
    notice(error.message, 'error');
  } finally {
    studio.busy = false;
    drawEditors();
  }
}

$('apply').addEventListener('click', async () => {
  if (studio.busy || $('apply').disabled) return;
  const patch = changes();
  studio.busy = true;
  drawEditors();
  try {
    if (studio.preview) {
      const next = { ...studio.deviceState, ...patch };
      next.activeDpiIndex = patch.activeDpi ?? studio.deviceState.activeDpiIndex;
      next.activeDpi = next.dpi[next.activeDpiIndex];
      loadState(next);
      notice('미리보기 값을 업데이트했어요.', 'success');
    } else {
      notice('마우스에 설정을 쓰고 다시 읽는 중…');
      const state = await bridge.apply(studio.selected.id, patch, studio.deviceState.profile);
      loadState(state);
      notice(state.warning ?? '마우스 설정을 업데이트했어요.', state.warning ? '' : 'success');
    }
  } catch (error) {
    notice(error.message + ' 새로 고침으로 장치 상태를 확인할 수 있어요.', 'error');
  } finally {
    studio.busy = false;
    drawEditors();
  }
});

$('discard').addEventListener('click', () => {
  studio.draft = clone(studio.baseline);
  drawEditors();
  notice('편집을 되돌렸어요.');
});
$('refresh').addEventListener('click', () => { if (canReload()) refresh(studio.selected?.id); });
$('devices').addEventListener('change', (e) => {
  if (canReload()) refresh(e.target.value);
  else e.target.value = studio.selected?.id ?? '';
});
$('preview').addEventListener('click', () => {
  if (!canReload()) return;
  if (studio.preview) refresh();
  else usePreview();
});

function showView(view, focus = false) {
  studio.view = view;
  for (const button of document.querySelectorAll('.nav-button')) {
    const active = button.dataset.view === view;
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
    $(button.dataset.view).hidden = !active;
  }
  if (focus) {
    const heading = $(view + '-heading');
    heading.tabIndex = -1;
    heading.focus({ preventScroll: true });
  }
}
for (const button of document.querySelectorAll('.nav-button')) {
  button.addEventListener('click', () => showView(button.dataset.view, true));
}

async function storePresets(next) {
  if (bridge) await bridge.savePresets(next);
  else localStorage.setItem('miku-presets', JSON.stringify(next));
  studio.presets = next;
  renderPresets();
}

function loadPreset(preset) {
  let applied = false;
  for (const key of fields) {
    const value = preset.settings[key];
    if (!writable(key) || value == null || (key !== 'activeDpi' && studio.draft[key] == null)) continue;
    if (key === 'dpi' && (value.length !== studio.draft.dpi.length || !value.every(validDpi))) continue;
    if (key === 'activeDpi' && (!Number.isInteger(value) || value < 0 || value >= studio.draft.dpi.length)) continue;
    if (key === 'polling' && !(studio.caps.polling?.options ?? pollingRates).includes(value)) continue;
    if (key === 'lighting' && !studio.preview && !(studio.caps.lighting?.modes ?? [studio.draft.lighting.mode]).includes(value.mode)) continue;
    studio.draft[key] = clone(value);
    applied = true;
  }
  if (!applied) {
    notice('이 연결에서 불러올 수 있는 설정이 없어요. 장치를 연결하거나 미리보기 모드를 열어 주세요.', 'error');
    return;
  }
  drawEditors();
  showView('performance', true);
  notice('프리셋을 편집기에 불러왔어요. 적용 버튼을 누르면 반영돼요.');
}

function renderPresets() {
  const list = $('preset-list');
  list.replaceChildren();
  if (!studio.presets.length) {
    const empty = document.createElement('li');
    empty.className = 'hint';
    empty.textContent = '저장한 프리셋이 없어요.';
    list.append(empty);
  }
  for (const preset of studio.presets) {
    const row = document.createElement('li');
    const name = document.createElement('strong');
    name.textContent = preset.name;
    const load = document.createElement('button');
    load.className = 'secondary';
    load.textContent = '불러오기';
    load.setAttribute('aria-label', preset.name + ' 불러오기');
    load.addEventListener('click', () => { if (!studio.busy && canReload()) loadPreset(preset); });
    const remove = document.createElement('button');
    remove.className = 'quiet';
    remove.textContent = '삭제';
    remove.setAttribute('aria-label', preset.name + ' 삭제');
    remove.addEventListener('click', async () => {
      if (studio.busy || !window.confirm('‘' + preset.name + '’ 프리셋을 삭제할까요?')) return;
      try { await storePresets(studio.presets.filter((entry) => entry.id !== preset.id)); }
      catch (error) { notice(error.message, 'error'); }
    });
    row.append(name, load, remove);
    list.append(row);
  }
}

$('save-preset').addEventListener('submit', async (event) => {
  event.preventDefault();
  const name = $('preset-name').value.trim();
  if (!name || studio.busy || $('save-preset').querySelector('button').disabled) return;
  try {
    const settings = settingsOf(studio.draft);
    if (settings.lighting?.mode === 'battery') delete settings.lighting;
    await storePresets([...studio.presets, { id: crypto.randomUUID(), name, settings }]);
    $('preset-name').value = '';
    notice('이 컴퓨터에 프리셋을 저장했어요.', 'success');
  } catch (error) {
    notice(error.message, 'error');
  }
});

async function init() {
  if (bridge) await refresh();
  else usePreview();
  try {
    studio.presets = bridge ? await bridge.loadPresets() : JSON.parse(localStorage.getItem('miku-presets') ?? '[]');
    renderPresets();
  } catch (error) {
    notice('프리셋을 읽지 못했어요. ' + error.message, 'error');
  }
}
init();

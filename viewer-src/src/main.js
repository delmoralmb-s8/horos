import * as cornerstone from '@cornerstonejs/core';
import { init as csInit, RenderingEngine, Enums } from '@cornerstonejs/core';
import * as cornerstoneTools from '@cornerstonejs/tools';
import cornerstoneDICOMImageLoader from '@cornerstonejs/dicom-image-loader';
import dicomParser from 'dicom-parser';

const {
  ToolGroupManager,
  WindowLevelTool,
  PanTool,
  ZoomTool,
  StackScrollTool,
  StackScrollMouseWheelTool,
  Enums: ToolEnums,
  utilities: toolUtilities,
  init: csToolsInit,
  addTool,
} = cornerstoneTools;

const { ViewportType, RequestType } = Enums;
const renderingEngineId = 're';
const viewportId = 'vp';
const toolGroupId = 'tg';

const $ = (sel) => document.querySelector(sel);
const statusEl = () => $('#status');

let renderingEngine;
let allStudies = [];
let worklistLoaded = false;
let embeddedMode = false; // abierto desde el ícono del ojo (?xid=), sin login/worklist propios
let sid = null;
let cinePlaying = false;
let cineFps = 12;
let currentSeriesTags = null; // tags DICOM de la serie activa (constantes por frame), para las esquinas 1/2/4
let lastPixelCoords = null;

// ---------- Bootstrap ----------
async function boot() {
  await initCornerstone();
  await csToolsInit();
  cornerstoneDICOMImageLoader.external.cornerstone = cornerstone;
  cornerstoneDICOMImageLoader.external.dicomParser = dicomParser;
  cornerstoneDICOMImageLoader.configure({
    decodeConfig: { convertFloatPixelDataToInt: false, use16BitDataType: true },
  });
  cornerstoneDICOMImageLoader.webWorkerManager.initialize({
    maxWebWorkers: Math.max(1, (navigator.hardwareConcurrency || 2) - 1),
    startWebWorkersOnDemand: true,
    taskConfiguration: { decodeTask: { initializeCodecsOnStartup: false } },
  });

  renderingEngine = new RenderingEngine(renderingEngineId);
  renderingEngine.enableElement({
    viewportId,
    element: $('#viewport'),
    type: ViewportType.STACK,
  });

  [WindowLevelTool, PanTool, ZoomTool, StackScrollTool, StackScrollMouseWheelTool].forEach((t) =>
    addTool(t)
  );
  const toolGroup = ToolGroupManager.createToolGroup(toolGroupId);
  [WindowLevelTool, PanTool, ZoomTool].forEach((t) => toolGroup.addTool(t.toolName));
  toolGroup.addTool(StackScrollTool.toolName);
  toolGroup.addTool(StackScrollMouseWheelTool.toolName);
  toolGroup.addViewport(viewportId, renderingEngineId);
  // rueda del mouse = scroll de stack, siempre activo, no estorba a Wwwc/Pan/Zoom (botón izquierdo)
  toolGroup.setToolActive(StackScrollMouseWheelTool.toolName);
  setActiveTool('Wwwc');
  wireUpUI();

  const params = new URLSearchParams(location.search);
  const xid = params.get('xid');
  sid = params.get('sid');
  const preselectSeries = params.get('series');
  if (xid) {
    embeddedMode = true;
    await openEmbedded(xid, preselectSeries);
  }
}

async function initCornerstone() {
  await csInit();
}

function withSid(url) {
  if (!sid) return url;
  return url + (url.includes('?') ? '&' : '?') + 'sid=' + encodeURIComponent(sid);
}

function buildImageId({ studyUID, seriesUID, objectUID }) {
  return `wadouri:/wado?${new URLSearchParams({
    requestType: 'WADO',
    studyUID,
    seriesUID,
    objectUID,
    contentType: 'application/dicom',
  }).toString()}`;
}

// ---------- Overlay DICOM: lectura de tags crudos ----------
// Se leen directamente del DICOM (no vía metaData providers de Cornerstone,
// que solo cubren un puñado de módulos estándar) para tener acceso a paciente/
// estudio/institución sin tener que exponer campos nuevos en el backend.
const DICOM_TAGS = {
  patientName: 'x00100010',
  patientId: 'x00100020',
  patientBirthDate: 'x00100030',
  patientSex: 'x00100040',
  patientAge: 'x00101010',
  institutionName: 'x00080080',
  studyDescription: 'x00081030',
  requestedProcedureDescription: 'x00321060',
  studyId: 'x00200010',
  accessionNumber: 'x00080050',
  sliceThickness: 'x00180050',
};

async function fetchSeriesTags(imageId) {
  const url = imageId.replace(/^wadouri:/, '');
  const buffer = await (await fetch(url)).arrayBuffer();
  const dataSet = dicomParser.parseDicom(new Uint8Array(buffer));
  const get = (tag) => (dataSet.string(tag) || '').trim();
  return {
    patientName: formatName(get(DICOM_TAGS.patientName)),
    patientId: get(DICOM_TAGS.patientId),
    patientBirthDate: formatDate(get(DICOM_TAGS.patientBirthDate)),
    patientSex: get(DICOM_TAGS.patientSex),
    patientAge: get(DICOM_TAGS.patientAge).replace(/^0+(?=\d)/, ''),
    institutionName: get(DICOM_TAGS.institutionName),
    procedureName: get(DICOM_TAGS.requestedProcedureDescription) || get(DICOM_TAGS.studyDescription),
    studyId: get(DICOM_TAGS.studyId),
    accessionNumber: get(DICOM_TAGS.accessionNumber),
    sliceThickness: get(DICOM_TAGS.sliceThickness),
  };
}

function renderStaticOverlays(tags, series) {
  $('#ol-tl').textContent = [
    tags.patientName,
    [tags.patientBirthDate, tags.patientSex, tags.patientAge && `${tags.patientAge}y`].filter(Boolean).join('  '),
    tags.patientId && `ID: ${tags.patientId}`,
  ].filter(Boolean).join('\n');

  $('#ol-tr').textContent = [
    tags.institutionName,
    tags.procedureName,
    tags.studyId && `Study ID: ${tags.studyId}`,
    tags.accessionNumber && `Acc#: ${tags.accessionNumber}`,
  ].filter(Boolean).join('\n');

  $('#ol-bl').textContent = [
    series.seriesDescription || series.desc || '',
    tags.sliceThickness && `Slice: ${tags.sliceThickness}mm`,
  ].filter(Boolean).join('\n');
}

function updateDynamicOverlay(vp, pixelCoords) {
  const idx = vp.getCurrentImageIdIndex();
  const total = vp.getImageIds().length;
  const { voiRange } = vp.getProperties();
  const lines = [`${idx + 1}/${total}`];
  if (voiRange) {
    const width = Math.round(voiRange.upper - voiRange.lower);
    const center = Math.round((voiRange.upper + voiRange.lower) / 2);
    lines.push(`W: ${width}  L: ${center}`);
  }
  if (pixelCoords) {
    lines.push(`X: ${Math.round(pixelCoords[0])}  Y: ${Math.round(pixelCoords[1])}`);
  }
  $('#ol-br').textContent = lines.join('\n');
}

// ---------- Modo embebido (abierto desde el ícono del ojo en Horos) ----------
async function openEmbedded(studyXid, preselectSeriesXid) {
  const seriesList = await (await fetch(withSid(`/seriesList.json?xid=${encodeURIComponent(studyXid)}`))).json();
  const series = seriesList.filter((s) => s.modality !== 'SR');
  const studyInstanceUID = (series[0] || seriesList[0] || {}).studyInstanceUID;
  let study = {};
  try {
    study = (await (await fetch(withSid('/studyList.json'))).json())
      .find((s) => s.studyInstanceUID === studyInstanceUID) || {};
  } catch {
    /* studyList.json puede no incluir estudios ajenos al usuario actual; seguimos con lo que ya tenemos */
  }
  openViewer(
    {
      name: study.name,
      date: study.date,
      modality: study.modality || (series[0] || {}).modality,
      studyInstanceUID,
      _series: series,
    },
    preselectSeriesXid
  );
}

// ---------- Vista del visor ----------
function setView(view) {
  document.body.dataset.view = view;
  const loggedArea = view !== 'login';
  $('#logoutBtn').style.display = loggedArea && !embeddedMode ? '' : 'none';
  const isViewer = view === 'viewer';
  $('#backBtn').style.display = isViewer ? '' : 'none';
  $('#viewerTools').style.display = isViewer ? 'inline-flex' : 'none';
  if (!isViewer) $('#patient').textContent = '';
  if (isViewer) requestAnimationFrame(() => renderingEngine.resize(true));
}

function formatName(name) {
  return (name || 'Anónimo').replace(/\^/g, ' ').replace(/\s+/g, ' ').trim();
}

function formatDate(d) {
  if (!d || d.length < 8) return d || '';
  return `${d.slice(6, 8)}/${d.slice(4, 6)}/${d.slice(0, 4)}`;
}

function openViewer(study, preselectSeriesXid) {
  setView('viewer');
  $('#patient').textContent = `${formatName(study.name)} · ${study.modality || ''} · ${formatDate(study.date)}`;
  renderSidebar(study, preselectSeriesXid);
  if (!study._series.length) {
    statusEl().innerHTML = 'Sin imágenes visualizables';
    return;
  }
  const wanted = preselectSeriesXid && study._series.find((s) => s.xid === preselectSeriesXid);
  loadSeries(wanted || study._series[0], study);
}

function renderSidebar(study, preselectSeriesXid) {
  const sidebar = $('#sidebar');
  sidebar.innerHTML = '<div class="lbl">Series</div>';
  study._series.forEach((series, idx) => {
    const isActive = preselectSeriesXid ? series.xid === preselectSeriesXid : idx === 0;
    const el = document.createElement('div');
    el.className = 'series' + (isActive ? ' active' : '');
    el.innerHTML = `<div class="sthumb"></div><div class="sinfo"><div class="m">${series.modality || '—'}<span class="cnt">…</span></div><div class="d">${
      series.seriesDescription || series.desc || series.seriesInstanceUID.slice(-6)
    }</div></div>`;
    el.addEventListener('click', () => {
      sidebar.querySelectorAll('.series').forEach((n) => n.classList.remove('active'));
      el.classList.add('active');
      loadSeries(series, study);
    });
    sidebar.appendChild(el);
    // objectUID debe ser un sopInstanceUID real de una imagen (el backend lo valida
    // contra DicomImage.compressedSopInstanceUID) — series.xid es el id de la SERIE,
    // no de una imagen, así que el WADO no encontraba nada y la miniatura salía en
    // negro. seriesList.json ya manda keyInstanceUID (sopInstanceUID de la imagen de
    // en medio de la serie) justo para esto.
    renderThumb(el.querySelector('.sthumb'), buildImageId({
      studyUID: study.studyInstanceUID,
      seriesUID: series.seriesInstanceUID,
      objectUID: series.keyInstanceUID,
    }));
    // seriesList.json no trae el número de imágenes por serie (solo el conteo total
    // del estudio) — se cuenta pidiendo /series.json, el mismo endpoint que ya se usa
    // al abrir la serie completa, en vez de agregar un campo nuevo al backend Obj-C.
    fetch(withSid(`/series.json?xid=${encodeURIComponent(series.xid || series.seriesInstanceUID)}`))
      .then((r) => r.json())
      .then((objectUIDs) => {
        el.querySelector('.cnt').textContent = ` · ${objectUIDs.length} img${objectUIDs.length === 1 ? '' : 's'}`;
      })
      .catch(() => (el.querySelector('.cnt').textContent = ''));
  });
}

async function renderThumb(container, imageId) {
  // Miniatura estática vía loadImageToCanvas: sin enableElement/viewport persistente.
  // La versión anterior creaba un StackViewport (contexto WebGL) por cada serie y
  // nunca lo liberaba — cada estudio visitado sumaba más contextos vivos, lo cual
  // volvía pesado tanto el scroll de la barra lateral como el avance de imágenes
  // en el visor principal (todos compartían la misma rendering engine).
  const canvas = document.createElement('canvas');
  container.innerHTML = '';
  container.appendChild(canvas);
  // loadImageToCanvas fija sus propias dimensiones a partir de canvas.width/height
  // (256px físicos si thumbnail:true, ignorando el tamaño real del contenedor) y
  // luego calcula canvas.style.width/height = canvas.width/devicePixelRatio — por
  // eso la miniatura salía chica y pegada a la esquina en vez de llenar la caja.
  // Se evita pasando thumbnail:false y fijando nosotros el tamaño físico según
  // el tamaño real (CSS) del contenedor × devicePixelRatio, para que el cálculo
  // interno de estilo dé justo el 100% de la caja.
  const dpr = window.devicePixelRatio || 1;
  const side = Math.round((container.clientWidth || 170) * dpr);
  canvas.width = side;
  canvas.height = side;
  try {
    await cornerstone.utilities.loadImageToCanvas({
      canvas,
      imageId,
      thumbnail: false,
      requestType: RequestType.Thumbnail,
    });
  } catch {
    container.innerHTML = '<div class="ph">🩻</div>';
  }
}

async function loadSeries(series, study) {
  stopCine();
  const status = statusEl();
  status.style.display = 'flex';
  status.querySelector('.bar')?.remove();
  status.innerHTML = `Cargando serie… <span id="statusCount"></span><div class="bar"><div id="statusBarFill"></div></div>`;
  const bar = status.querySelector('#statusBarFill');
  bar.style.width = '10%'; // barra indeterminada simple: sin % real de descarga por imagen, solo feedback de progreso
  bar.style.transition = 'width 6s ease-out';
  requestAnimationFrame(() => (bar.style.width = '90%'));

  const objectUIDs = await (await fetch(
    withSid(`/series.json?xid=${encodeURIComponent(series.xid || series.seriesInstanceUID)}`)
  )).json();
  const imageIds = objectUIDs.map((objectUID) =>
    buildImageId({ studyUID: study.studyInstanceUID, seriesUID: series.seriesInstanceUID, objectUID })
  );
  const vp = renderingEngine.getViewport(viewportId);
  await vp.setStack(imageIds, 0);
  vp.render();
  status.style.display = 'none';
  updateHud(series, imageIds.length);
  setupFrameSlider(vp, imageIds.length);
  updateDynamicOverlay(vp);

  try {
    currentSeriesTags = await fetchSeriesTags(imageIds[0]);
    renderStaticOverlays(currentSeriesTags, series);
  } catch (err) {
    console.error('No se pudieron leer los tags DICOM para el overlay:', err);
  }
}

function updateHud(series, count) {
  $('#hud').textContent = `${series.modality} · ${count} img${count === 1 ? '' : 's'} · ${
    series.seriesDescription || series.desc || ''
  }`;
}

// ---------- Barra de posición del stack (horizontal N de N + vertical) ----------
let sliderDragging = false;
function setupFrameSlider(vp, count) {
  const bar = $('#scrollbar');
  const vbar = $('#vscrollbar');
  const visible = count > 1;
  bar.style.display = visible ? 'flex' : 'none';
  vbar.style.display = visible ? 'flex' : 'none';
  if (!visible) return;
  $('#frameSlider').max = String(count - 1);
  $('#frameSliderV').max = String(count - 1);
  syncFrameSlider(vp);
}

function syncFrameSlider(vp) {
  if (sliderDragging) return;
  const idx = vp.getCurrentImageIdIndex();
  const total = vp.getImageIds().length;
  $('#frameSlider').value = String(idx);
  $('#frameSliderV').value = String(idx);
  $('#frameCount').textContent = `${idx + 1} de ${total}`;
}

// ---------- Toolbar ----------
const TOOL_MAP = { Wwwc: WindowLevelTool, Pan: PanTool, Zoom: ZoomTool };
function setActiveTool(name) {
  const toolGroup = ToolGroupManager.getToolGroup(toolGroupId);
  Object.values(TOOL_MAP).forEach((t) => toolGroup.setToolPassive(t.toolName));
  toolGroup.setToolActive(TOOL_MAP[name].toolName, {
    bindings: [{ mouseButton: ToolEnums.MouseBindings.Primary }],
  });
  document.querySelectorAll('#viewerTools button[data-tool]').forEach((b) =>
    b.classList.toggle('active', b.dataset.tool === name)
  );
}

function toggleCine() {
  const vp = renderingEngine.getViewport(viewportId);
  const el = vp.element;
  const btn = $('#cineBtn');
  if (cinePlaying) {
    stopCine();
  } else {
    toolUtilities.cine.playClip(el, { framesPerSecond: cineFps });
    cinePlaying = true;
    btn.textContent = '⏸ Cine';
  }
}
function stopCine() {
  if (!cinePlaying) return;
  const vp = renderingEngine.getViewport(viewportId);
  toolUtilities.cine.stopClip(vp.element);
  cinePlaying = false;
  const btn = $('#cineBtn');
  if (btn) btn.textContent = '▶ Cine';
}

function setCineFps(fps) {
  cineFps = fps;
  $('#fpsLabel').textContent = `${fps} fps`;
  if (cinePlaying) {
    // reinicia el clip para que tome la nueva velocidad de inmediato
    const vp = renderingEngine.getViewport(viewportId);
    toolUtilities.cine.stopClip(vp.element);
    toolUtilities.cine.playClip(vp.element, { framesPerSecond: cineFps });
  }
}

// scroll de stack con flechas de teclado (la rueda del mouse ya la maneja StackScrollMouseWheelTool)
function handleArrowScroll(e) {
  if (document.body.dataset.view !== 'viewer') return;
  if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
  const active = document.activeElement;
  if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) return;
  e.preventDefault();
  const vp = renderingEngine.getViewport(viewportId);
  toolUtilities.scroll(vp, { delta: e.key === 'ArrowUp' ? -1 : 1 });
}

// ---------- Home / Worklist (prototipo, no conectado al login real) ----------
async function goHome() {
  setView('home');
  allStudies = await (await fetch('/studyList.json')).json();
  $('#allCount').textContent = `${allStudies.length} estudio${allStudies.length === 1 ? '' : 's'}`;
}

async function goWorklist(filter = '') {
  setView('worklist');
  await renderWorklist();
  $('#wlFilter').value = filter;
  applyFilter(filter);
}

async function renderWorklist() {
  if (worklistLoaded) return;
  worklistLoaded = true;
  const grid = $('#grid');
  grid.innerHTML = '';
  $('#wlSub').textContent = `${allStudies.length} estudio${allStudies.length === 1 ? '' : 's'}`;
  for (const study of allStudies) {
    const series = await (await fetch(`/seriesList.json?xid=${encodeURIComponent(study.studyInstanceUID)}`)).json();
    study._series = series.filter((s) => s.modality !== 'SR');
    const row = document.createElement('div');
    row.className = 'row';
    row.dataset.name = formatName(study.name).toLowerCase();
    const seriesLabel = `${study.seriesCount} serie${study.seriesCount === '1' ? '' : 's'}`;
    row.innerHTML = `
      <div class="thumb"><div class="ph">🩻</div></div>
      <div class="info">
        <div class="l1">${formatName(study.name)}<span class="m">${study.modality || '—'} · ${seriesLabel}</span></div>
        <div class="l2">${study.studyName || 'Estudio'}</div>
      </div>
      <div class="date">${formatDate(study.date)}</div>
      <div class="acts">
        <button class="act" data-act="cornerstone" title="Visor web (Cornerstone)">👁</button>
      </div>`;
    row.querySelector('[data-act="cornerstone"]').addEventListener('click', (e) => {
      e.stopPropagation();
      openViewer(study);
    });
    row.addEventListener('click', () => openViewer(study));
    grid.appendChild(row);
  }
}

function applyFilter(text) {
  text = (text || '').trim().toLowerCase();
  document.querySelectorAll('#grid .row').forEach((row) => {
    row.style.display = !text || row.dataset.name.includes(text) ? '' : 'none';
  });
}

// ---------- Wiring ----------
function wireUpUI() {
  $('#loginForm').addEventListener('submit', (e) => {
    e.preventDefault();
    goHome();
  });
  $('#logoutBtn').addEventListener('click', () => setView('login'));
  $('#brandHome').addEventListener('click', () => (embeddedMode ? null : goHome()));
  $('#tileAll').addEventListener('click', () => goWorklist());
  document.querySelectorAll('#viewerTools button[data-tool]').forEach((b) =>
    b.addEventListener('click', () => setActiveTool(b.dataset.tool))
  );
  $('#cineBtn').addEventListener('click', toggleCine);
  $('#reset').addEventListener('click', () => {
    const vp = renderingEngine.getViewport(viewportId);
    vp.resetCamera();
    vp.resetProperties?.();
    vp.render();
  });
  $('#backBtn').addEventListener('click', () => {
    stopCine();
    if (embeddedMode) {
      location.href = '/studyList?browse=all';
    } else {
      goWorklist($('#wlFilter').value);
    }
  });
  $('#wlFilter').addEventListener('input', (e) => applyFilter(e.target.value));
  document.addEventListener('keydown', handleArrowScroll);

  // barra de posición: se actualiza sola con rueda/flechas/cine, y también se puede arrastrar
  $('#viewport').addEventListener(Enums.Events.STACK_NEW_IMAGE, () => {
    const vp = renderingEngine.getViewport(viewportId);
    syncFrameSlider(vp);
    updateDynamicOverlay(vp, lastPixelCoords);
  });
  $('#viewport').addEventListener(Enums.Events.VOI_MODIFIED, () =>
    updateDynamicOverlay(renderingEngine.getViewport(viewportId), lastPixelCoords)
  );

  const gotoFrame = (idx) => {
    sliderDragging = true;
    const vp = renderingEngine.getViewport(viewportId);
    vp.setImageIdIndex(idx);
    $('#frameCount').textContent = `${idx + 1} de ${vp.getImageIds().length}`;
    $('#frameSlider').value = String(idx);
    $('#frameSliderV').value = String(idx);
  };
  const slider = $('#frameSlider');
  const sliderV = $('#frameSliderV');
  slider.addEventListener('input', () => gotoFrame(Number(slider.value)));
  sliderV.addEventListener('input', () => gotoFrame(Number(sliderV.value)));
  [slider, sliderV].forEach((s) => s.addEventListener('change', () => (sliderDragging = false)));

  // control de velocidad de cine (1-72 fps)
  $('#fpsSlider').addEventListener('input', (e) => setCineFps(Number(e.target.value)));

  // esquina inferior-derecha: coordenadas de pixel bajo el cursor
  $('#viewport').addEventListener('mousemove', (e) => {
    const vp = renderingEngine.getViewport(viewportId);
    const rect = $('#viewport').getBoundingClientRect();
    const canvasPos = [e.clientX - rect.left, e.clientY - rect.top];
    try {
      const worldPos = vp.canvasToWorld(canvasPos);
      const imageId = vp.getCurrentImageId ? vp.getCurrentImageId() : vp.getImageIds()[vp.getCurrentImageIdIndex()];
      lastPixelCoords = cornerstone.utilities.worldToImageCoords(imageId, worldPos);
    } catch {
      lastPixelCoords = null;
    }
    updateDynamicOverlay(vp, lastPixelCoords);
  });
}

boot().catch((err) => {
  console.error(err);
  const status = statusEl();
  if (status) status.textContent = 'Error: ' + err.message;
});

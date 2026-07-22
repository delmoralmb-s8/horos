// Abre Weasis via su protocolo weasis://. NO intentamos adivinar si "no se abrio":
// los navegadores modernos (Chrome/Edge/Safari) muestran su propio dialogo de
// "¿permitir abrir Weasis?" antes de lanzar la app, y por diseño (anti-fingerprinting)
// ya no disparan blur/visibilitychange de forma confiable para ese tipo de dialogo --
// medir el foco para "detectar instalado" da falsos negativos incluso con Weasis
// ya instalado y funcionando. En vez de eso: siempre intentamos el link, y siempre
// ofrecemos un aviso pequeño y descartable para bajar el instalador si hiciera falta.
// Funciona igual si el portal se ve desde localhost o remoto (VPN/red local).
function openWeasisOrInstall(weasisURI) {
	location.href = weasisURI;
	showWeasisFallbackBanner('/weasis-installer');
}

function detectPlatform() {
	// El sistema operativo SI se reporta bien en el User-Agent (a diferencia de la
	// arquitectura de CPU en Mac, que los navegadores falsean por compatibilidad).
	var isWindows = /Windows/i.test(navigator.userAgent);
	var renderer = '';
	try {
		var canvas = document.createElement('canvas');
		var gl = canvas.getContext('webgl') || canvas.getContext('experimental-webgl');
		var ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
		if (ext) renderer = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '';
	} catch (e) { /* sin WebGL, seguimos sin arquitectura detectada */ }
	// Apple Silicon via el nombre del GPU (ej. "Apple M1"..."Apple M4"). Intel-Mac
	// cliente: sin auto-deteccion todavia, se ofrece como opcion manual en el chooser.
	var isAppleSilicon = !isWindows && (/Apple M\d/i.test(renderer) || /Apple GPU/i.test(renderer));
	if (isWindows) return 'windows';
	if (isAppleSilicon) return 'aarch64';
	return null; // no confiamos en la deteccion: que elija la persona
}

function showWeasisFallbackBanner(installerURL) {
	var old = document.getElementById('weasisFallback');
	if (old) old.remove();

	var recommended = detectPlatform();
	var dlHref = installerURL + (recommended ? ('?arch=' + recommended) : '');

	var bar = document.createElement('div');
	bar.id = 'weasisFallback';
	bar.style.cssText = 'position:fixed;left:50%;bottom:20px;transform:translateX(-50%);z-index:9999;' +
		'background:#14181d;border:1px solid #313c48;border-radius:10px;padding:10px 16px;' +
		'display:flex;align-items:center;gap:12px;color:#eef1f5;font:13px/1 system-ui,-apple-system,sans-serif;' +
		'box-shadow:0 8px 24px rgba(0,0,0,.4);';
	bar.innerHTML =
		'<span>¿Weasis no se abrió?</span>' +
		'<a href="' + dlHref + '" style="color:#18C0F2;font-weight:700;text-decoration:none;">Descargar instalador</a>' +
		(recommended ? '<a href="#" id="weasisOtherOS" style="color:#9aa4b2;text-decoration:underline;">otra plataforma</a>' : '') +
		'<button type="button" id="weasisFallbackClose" aria-label="Cerrar" style="background:none;border:none;color:#9aa4b2;cursor:pointer;font-size:16px;line-height:1;padding:0;">×</button>';
	document.body.appendChild(bar);

	document.getElementById('weasisFallbackClose').onclick = function () { bar.remove(); };
	var otherOS = document.getElementById('weasisOtherOS');
	if (otherOS) otherOS.onclick = function (e) { e.preventDefault(); bar.remove(); showWeasisChooser(installerURL); };

	setTimeout(function () { if (document.body.contains(bar)) bar.remove(); }, 15000);
}

function showWeasisChooser(installerURL) {
	if (document.getElementById('weasisChooser')) return;
	var box = document.createElement('div');
	box.id = 'weasisChooser';
	box.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,.6);z-index:9999;display:flex;align-items:center;justify-content:center;';
	box.innerHTML =
		'<div style="background:#14181d;border:1px solid #313c48;border-radius:12px;padding:24px;max-width:320px;text-align:center;color:#eef1f5;font-family:system-ui,-apple-system,sans-serif;">' +
		'<p style="margin:0 0 16px;font-weight:700;">Elige tu equipo para descargar el instalador de Weasis:</p>' +
		'<a href="' + installerURL + '?arch=aarch64" style="display:block;margin-bottom:8px;padding:10px;border-radius:8px;background:linear-gradient(160deg,#18C0F2,#0B60DB);color:#fff;text-decoration:none;font-weight:700;">Mac Apple Silicon (M1/M2/M3/M4)</a>' +
		'<a href="' + installerURL + '?arch=x86-64" style="display:block;margin-bottom:8px;padding:10px;border-radius:8px;background:#1c232b;border:1px solid #313c48;color:#eef1f5;text-decoration:none;font-weight:700;">Mac Intel</a>' +
		'<a href="' + installerURL + '?arch=windows" style="display:block;margin-bottom:12px;padding:10px;border-radius:8px;background:#1c232b;border:1px solid #313c48;color:#eef1f5;text-decoration:none;font-weight:700;">Windows</a>' +
		'<button type="button" onclick="document.getElementById(\'weasisChooser\').remove()" style="background:none;border:none;color:#9aa4b2;cursor:pointer;">Cancelar</button>' +
		'</div>';
	document.body.appendChild(box);
}

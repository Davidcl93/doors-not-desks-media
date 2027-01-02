/**
 * Doors Not Desks: subtítulos y estrenos.
 *
 * - Un vídeo solo se programa o se hace público si su casilla "Aprobado" está marcada en esta hoja.
 * - Al aprobarlo queda programado en YouTube con su fecha. Al desmarcarlo vuelve a oculto.
 * - El repositorio público solo propone fechas y subtítulos. Nunca aprueba nada.
 * - El programa no borra vídeos ni cambia títulos o descripciones. Solo rellena el idioma si está vacío.
 * - Las claves y el permiso se guardan en tu cuenta de Google, no en la hoja ni en el repositorio.
 */
const CANAL = 'UCadtRHeMZftyrKM0TG7Ih1w';
const REPO = 'https://raw.githubusercontent.com/Davidcl93/doors-not-desks-media/media/';
const HOJA = 'Estrenos';
const CABECERA = ['Vídeo', 'ID', 'Fecha y hora (Tokio)', 'Aprobado', 'Subtítulos', 'Estado', 'Idioma'];
const COL = { TITULO: 1, ID: 2, FECHA: 3, APROBADO: 4, SUBS: 5, ESTADO: 6, IDIOMA: 7 };
const MARGEN_MS = 2 * 60 * 60 * 1000; // Si pasan más de 2 horas, no estrena y pide otra fecha.
const ANTELACION_MS = 15 * 60 * 1000; // Con menos tiempo no se programa: lo estrena el programa a su hora.
const ESPERA_MS = 10 * 60 * 1000; // Si YouTube no estrena un programado en 10 minutos, lo hace el programa.

function onOpen() {
  SpreadsheetApp.getUi().createMenu('Doors Not Desks')
    .addItem('1. Ver la dirección de retorno', 'verRetorno')
    .addItem('2. Guardar claves', 'guardarClaves')
    .addItem('3. Conectar el canal', 'conectar')
    .addItem('4. Comprobar canal (solo lee)', 'comprobar')
    .addItem('5. Activar', 'activar')
    .addSeparator()
    .addItem('Actualizar ahora', 'actualizarAhora')
    .addItem('Poner idioma inglés (prueba con un vídeo)', 'probarIdioma')
    .addItem('Programar en YouTube los aprobados (primero prueba con uno)', 'programarAprobados')
    .addItem('Parar todo', 'parar')
    .addItem('Desconectar y borrar claves', 'desconectar')
    .addToUi();
}

/* ---------- Menú ---------- */

function comprobar() {
  const canales = (yt_('get', 'channels', { part: 'snippet', mine: true }).items) || [];
  const vistos = canales.map(function (c) { return c.snippet.title + ' (' + c.id + ')'; }).join('\n') || 'ninguno';
  if (!canales.some(function (c) { return c.id === CANAL; })) {
    avisar_('Has conectado otro canal.\n\nCanal que veo: ' + vistos +
      '\n\nNo se ha cambiado nada. Pulsa "3. Conectar el canal" y elige Doors Not Desks.');
    return;
  }
  const lista = videosDelCanal_().map(function (v) {
    return '- ' + v.snippet.title + ': ' + visibilidad_(v) + ', idioma ' + (v.snippet.defaultAudioLanguage || 'sin poner');
  }).join('\n') || 'Todavía no hay vídeos.';
  avisar_('Todo bien. Veo tu canal Doors Not Desks.\n\n' + lista + '\n\nNo se ha cambiado nada.');
}

function activar() {
  exigirCanal_();
  borrarActivadores_();
  ScriptApp.newTrigger('cadaHora').timeBased().everyHours(1).create();
  ScriptApp.newTrigger('cadaCincoMinutos').timeBased().everyMinutes(5).create();
  conCandado_(actualizar_);
  avisar_('Activado. Revisa la hoja "' + HOJA + '".\n\nNingún vídeo se hará público hasta que marques su casilla "Aprobado".');
}

function actualizarAhora() {
  exigirCanal_();
  conCandado_(actualizar_);
  avisar_('Hoja actualizada.');
}

/** Pone el idioma en un solo vídeo. Si no cambia nada más, lo deja automático para el resto. */
function probarIdioma() {
  exigirCanal_();
  const v = videosDelCanal_().filter(function (x) { return !x.snippet.defaultAudioLanguage; })[0];
  if (v) ponerIdioma_(v.id);
  PropertiesService.getUserProperties().setProperty('IDIOMA', 'si');
  avisar_(v
    ? 'Idioma puesto en "' + v.snippet.title + '".\n\nEl título, la descripción, las etiquetas, la categoría y la visibilidad siguen igual. El resto de vídeos se hará solo.'
    : 'Todos los vídeos tienen ya idioma. Los nuevos se harán solos.');
}

/** Primera vez: programa solo el aprobado con la fecha más lejana. Segunda vez: el resto, y queda automático. */
function programarAprobados() {
  exigirCanal_();
  const p = PropertiesService.getUserProperties();
  let texto = 'No hay ningún vídeo aprobado con fecha futura.';
  conCandado_(function () {
    const hoja = hoja_();
    const filas = leerFilas_(hoja).filter(function (f) {
      return f.aprobado === true && f.estado.indexOf('Público') !== 0 && fecha_(f.fecha) > Date.now() + ANTELACION_MS;
    });
    if (!filas.length) return;
    if (filas.some(function (f) { return p.getProperty('PROG_' + f.id); })) {
      p.setProperty('PROGRAMAR', 'si');
      estrenar_();
      texto = 'Hecho. Mira la columna "Estado".\n\nDesde ahora, cada vídeo que apruebes quedará programado en YouTube en unos 5 minutos.';
      return;
    }
    const f = filas.sort(function (a, b) { return fecha_(b.fecha) - fecha_(a.fecha); })[0];
    p.deleteProperty('NOPROG_' + f.id);
    programar_(hoja, f, fecha_(f.fecha));
    texto = 'Prueba con un solo vídeo: "' + hoja.getRange(f.n, COL.TITULO).getValue() + '".\n\nResultado: ' + hoja.getRange(f.n, COL.ESTADO).getValue() +
      '.\n\nSi ha quedado programado, compruébalo en YouTube Studio y vuelve a pulsar esta opción para programar el resto.';
  });
  avisar_(texto);
}

function parar() {
  borrarActivadores_();
  avisar_('Parado. No se añadirán subtítulos ni se estrenará ningún vídeo hasta que vuelvas a activarlo.' + desprogramarTodo_());
}

/* ---------- Conexión con YouTube ---------- */

function retorno_() {
  return 'https://script.google.com/macros/d/' + ScriptApp.getScriptId() + '/usercallback';
}

function verRetorno() {
  ventana_('Dirección de retorno', '<p>Copia esta dirección completa en Google Cloud, en <b>URIs de redireccionamiento autorizados</b>:</p>' +
    '<textarea readonly rows="4" style="width:100%" onclick="this.select()">' + retorno_() + '</textarea>');
}

function guardarClaves() {
  const id = preguntar_('ID de cliente', 'Pega el ID de cliente. Termina en .apps.googleusercontent.com');
  if (id === null) return;
  if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(id)) { avisar_('Ese no parece un ID de cliente. No se ha guardado nada.'); return; }
  const secreto = preguntar_('Secreto del cliente', 'Pega el secreto del cliente. Se guarda en tu cuenta de Google y no aparece en la hoja.');
  if (secreto === null) return;
  if (!/^[\w-]{16,}$/.test(secreto)) { avisar_('Ese no parece un secreto de cliente. No se ha guardado nada.'); return; }
  const p = PropertiesService.getUserProperties();
  p.setProperties({ CLIENTE: id, SECRETO: secreto });
  p.deleteProperty('REFRESCO');
  CacheService.getUserCache().remove('ACCESO');
  avisar_('Claves guardadas. Ahora pulsa "3. Conectar el canal".');
}

function conectar() {
  const id = PropertiesService.getUserProperties().getProperty('CLIENTE');
  if (!id) { avisar_('Primero pulsa "2. Guardar claves".'); return; }
  const datos = {
    client_id: id,
    redirect_uri: retorno_(),
    response_type: 'code',
    scope: 'https://www.googleapis.com/auth/youtube.force-ssl',
    access_type: 'offline',
    prompt: 'select_account consent',
    state: ScriptApp.newStateToken().withMethod('alVolver').withTimeout(3600).createToken()
  };
  ventana_('Conectar el canal', '<p>Pulsa el enlace, elige tu correo y después el canal <b>Doors Not Desks</b>.</p>' +
    '<p><a target="_blank" href="https://accounts.google.com/o/oauth2/v2/auth?' + consulta_(datos).replace(/&/g, '&amp;') + '">Abrir el permiso de Google</a></p>' +
    '<p>Cuando termine, cierra esa pestaña y pulsa "4. Comprobar canal (solo lee)".</p>');
}

/** Google llama a esta función cuando aceptas el permiso. */
function alVolver(e) {
  const codigo = e && e.parameter && e.parameter.code;
  if (!codigo) return HtmlService.createHtmlOutput('No se ha concedido el permiso. Cierra esta pestaña y vuelve a intentarlo.');
  const p = PropertiesService.getUserProperties();
  const r = pedirPermiso_({ code: codigo, grant_type: 'authorization_code', redirect_uri: retorno_() });
  if (!r.refresh_token) return HtmlService.createHtmlOutput('Google no ha completado el permiso (' + escapar_(r.error || 'sin detalle') + '). Copia este mensaje y envíaselo a Claude.');
  p.setProperty('REFRESCO', r.refresh_token);
  CacheService.getUserCache().put('ACCESO', r.access_token, 3000);
  return HtmlService.createHtmlOutput('Permiso guardado. Cierra esta pestaña, vuelve a la hoja y pulsa "4. Comprobar canal (solo lee)".');
}

function desconectar() {
  borrarActivadores_();
  const pendientes = desprogramarTodo_();
  const p = PropertiesService.getUserProperties();
  const t = p.getProperty('REFRESCO');
  if (t) UrlFetchApp.fetch('https://oauth2.googleapis.com/revoke', { method: 'post', payload: { token: t }, muteHttpExceptions: true });
  ['CLIENTE', 'SECRETO', 'REFRESCO'].forEach(function (k) { p.deleteProperty(k); });
  CacheService.getUserCache().remove('ACCESO');
  avisar_('Desconectado. El permiso y las claves se han borrado, y el programa está parado.' + pendientes);
}

function pedirPermiso_(datos) {
  const p = PropertiesService.getUserProperties();
  datos.client_id = p.getProperty('CLIENTE');
  datos.client_secret = p.getProperty('SECRETO');
  const r = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', { method: 'post', payload: datos, muteHttpExceptions: true });
  try { return JSON.parse(r.getContentText()); } catch (e) { return { error: 'respuesta ' + r.getResponseCode() }; }
}

function acceso_() {
  const cache = CacheService.getUserCache();
  const guardado = cache.get('ACCESO');
  if (guardado) return guardado;
  const refresco = PropertiesService.getUserProperties().getProperty('REFRESCO');
  if (!refresco) throw new Error('Falta conectar el canal. Pulsa "3. Conectar el canal".');
  const r = pedirPermiso_({ refresh_token: refresco, grant_type: 'refresh_token' });
  if (!r.access_token) {
    throw new Error(r.error === 'invalid_grant'
      ? 'El permiso ha caducado. Pulsa "3. Conectar el canal".'
      : 'Google no ha dado acceso (' + (r.error || 'sin detalle') + ').');
  }
  cache.put('ACCESO', r.access_token, 3000);
  return r.access_token;
}

function yt_(metodo, recurso, parametros, cuerpo) {
  const o = { method: metodo, headers: { Authorization: 'Bearer ' + acceso_() }, muteHttpExceptions: true };
  if (cuerpo) { o.contentType = 'application/json'; o.payload = JSON.stringify(cuerpo); }
  return leerRespuesta_(UrlFetchApp.fetch('https://www.googleapis.com/youtube/v3/' + recurso + '?' + consulta_(parametros), o));
}

function subirSubtitulos_(datos, texto) {
  const corte = 'corte' + Utilities.getUuid();
  const cuerpo = '--' + corte + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(datos) +
    '\r\n--' + corte + '\r\nContent-Type: application/octet-stream\r\n\r\n' + texto + '\r\n--' + corte + '--';
  return leerRespuesta_(UrlFetchApp.fetch('https://www.googleapis.com/upload/youtube/v3/captions?uploadType=multipart&part=snippet', {
    method: 'post',
    contentType: 'multipart/related; boundary=' + corte,
    headers: { Authorization: 'Bearer ' + acceso_() },
    payload: Utilities.newBlob(cuerpo).getBytes(),
    muteHttpExceptions: true
  }));
}

function leerRespuesta_(r) {
  let d = {};
  try { d = JSON.parse(r.getContentText('UTF-8')); } catch (e) { /* sin detalle */ }
  if (r.getResponseCode() < 200 || r.getResponseCode() > 299) {
    if (r.getResponseCode() === 401) CacheService.getUserCache().remove('ACCESO');
    throw new Error('YouTube respondió ' + r.getResponseCode() + ': ' + ((d.error && d.error.message) || 'sin detalle'));
  }
  return d;
}

function consulta_(o) {
  return Object.keys(o).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(o[k]); }).join('&');
}

function escapar_(t) {
  return String(t).replace(/[&<>"]/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; });
}

function preguntar_(titulo, texto) {
  const ui = SpreadsheetApp.getUi();
  const r = ui.prompt(titulo, texto, ui.ButtonSet.OK_CANCEL);
  return r.getSelectedButton() === ui.Button.OK ? r.getResponseText().trim() : null;
}

function ventana_(titulo, html) {
  SpreadsheetApp.getUi().showModalDialog(
    HtmlService.createHtmlOutput('<div style="font-family:Arial,sans-serif;font-size:14px">' + html + '</div>').setWidth(480).setHeight(230), titulo);
}

/* ---------- Automático ---------- */

function cadaHora() {
  exigirCanal_();
  conCandado_(actualizar_);
}

function cadaCincoMinutos() {
  conCandado_(estrenar_);
}

/** Añade a la hoja los vídeos nuevos y sube los subtítulos que falten. */
function actualizar_() {
  const hoja = hoja_();
  const plan = leerPlan_();
  const videos = videosDelCanal_();
  const filas = leerFilas_(hoja);

  videos.slice().reverse().forEach(function (v) {
    if (v.status.privacyStatus === 'public') return;
    if (filas.some(function (f) { return f.id === v.id; })) return;
    const p = plan[v.snippet.title];
    const n = hoja.getLastRow() + 1;
    hoja.getRange(n, COL.FECHA).setNumberFormat('@');
    hoja.getRange(n, COL.TITULO, 1, 3).setValues([[textoSeguro_(v.snippet.title), textoSeguro_(v.id), (p && p.fecha) || '']]);
    hoja.getRange(n, COL.APROBADO).insertCheckboxes();
    hoja.getRange(n, COL.ESTADO).setValue('Pendiente de tu aprobación');
  });

  leerFilas_(hoja).forEach(function (f) {
    const v = videos.filter(function (x) { return x.id === f.id; })[0];
    if (!v) return;
    if (v.status.privacyStatus === 'public') {
      if (f.estado.indexOf('Público') !== 0) hoja.getRange(f.n, COL.ESTADO).setValue('Público');
      return;
    }
    if (PropertiesService.getUserProperties().getProperty('IDIOMA') === 'si') {
      let idioma = v.snippet.defaultAudioLanguage;
      try {
        if (!idioma) idioma = ponerIdioma_(v.id);
      } catch (e) {
        idioma = 'Error: ' + e.message;
      }
      hoja.getRange(f.n, COL.IDIOMA).setValue(textoSeguro_(idioma));
    }
    if (f.subs.indexOf('Listos') === 0) return;
    let nota;
    try {
      nota = subtitulos_(v, plan[v.snippet.title]);
    } catch (e) {
      nota = 'Error: ' + e.message;
    }
    hoja.getRange(f.n, COL.SUBS).setValue(textoSeguro_(nota));
  });
}

function subtitulos_(v, p) {
  const pistas = (yt_('get', 'captions', { part: 'snippet', videoId: v.id }).items) || [];
  const hay = pistas.some(function (c) {
    return String(c.snippet.trackKind).toLowerCase() !== 'asr' && /^en/i.test(c.snippet.language);
  });
  if (hay) return 'Listos';
  if (!p) return 'Sin archivo todavía';
  const r = UrlFetchApp.fetch(REPO + p.subtitulos, { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) return 'Sin archivo todavía';
  const texto = r.getContentText('UTF-8');
  if (!/^\uFEFF?\s*1\s*\r?\n\d\d:\d\d:\d\d,\d{3} --> /.test(texto)) return 'Error: el archivo no es un .srt válido';
  subirSubtitulos_({ snippet: { videoId: v.id, language: 'en', name: 'English', isDraft: false } }, texto);
  return 'Listos (añadidos por el programa)';
}

/**
 * Marca el vídeo como hablado en inglés. YouTube borra los campos que no se le envían,
 * así que se reenvían todos y después se comprueba que nada más ha cambiado.
 */
function ponerIdioma_(id) {
  const antes = leerVideo_(id);
  const s = { title: antes.snippet.title, description: antes.snippet.description || '', categoryId: antes.snippet.categoryId, defaultLanguage: antes.snippet.defaultLanguage || 'en', defaultAudioLanguage: 'en' };
  if (antes.snippet.tags) s.tags = antes.snippet.tags;
  const r = yt_('put', 'videos', { part: 'snippet' }, { id: id, snippet: s });
  // YouTube tarda unos segundos en mostrar el cambio.
  let despues = leerVideo_(id);
  for (let i = 0; i < 8 && !despues.snippet.defaultAudioLanguage; i++) {
    Utilities.sleep(4000);
    despues = leerVideo_(id);
  }
  if (huella_(antes) !== huella_(despues)) {
    PropertiesService.getUserProperties().deleteProperty('IDIOMA');
    throw new Error('Al poner el idioma ha cambiado otro dato de "' + antes.snippet.title + '". Revísalo en Studio. No se tocarán más vídeos.');
  }
  if (!despues.snippet.defaultAudioLanguage) throw new Error('YouTube no ha guardado el idioma (respuesta: ' + ((r.snippet && r.snippet.defaultAudioLanguage) || 'vacía') + ').');
  return despues.snippet.defaultAudioLanguage;
}

function leerVideo_(id) {
  const v = ((yt_('get', 'videos', { part: 'snippet,status', id: id }).items) || [])[0];
  if (!v || v.snippet.channelId !== CANAL) throw new Error('No encuentro este vídeo en tu canal.');
  return v;
}

/** Lo que no debe cambiar al poner el idioma. */
function huella_(v) {
  const n = v.snippet, e = v.status;
  return JSON.stringify([n.title, n.description || '', (n.tags || []).slice().sort(), n.categoryId, e.privacyStatus, e.publishAt || '', e.license, e.embeddable, e.publicStatsViewable, e.selfDeclaredMadeForKids, e.containsSyntheticMedia]);
}

/**
 * Programa en YouTube lo aprobado, quita la programación de lo que ya no lo está
 * y hace público a su hora lo que no se haya podido programar.
 */
function estrenar_() {
  const hoja = hoja_();
  const ahora = Date.now();
  const p = PropertiesService.getUserProperties();
  const tareas = [];
  leerFilas_(hoja).forEach(function (f) {
    if (f.estado.indexOf('Público') === 0) return;
    const puesta = Number(p.getProperty('PROG_' + f.id)) || null; // Fecha que este programa dejó en YouTube.
    const t = f.aprobado === true ? fecha_(f.fecha) : null;
    let motivo = '';
    if (f.aprobado !== true) motivo = 'Pendiente de tu aprobación';
    else if (t === null) motivo = 'Fecha no válida. Usa el formato 2027-01-05 23:00';
    else if (ahora - t > MARGEN_MS && t !== puesta) motivo = 'La fecha ya pasó. Pon una nueva';

    if (motivo) {
      if (puesta) tareas.push([f, function () { desprogramar_(hoja, f, motivo); }]);
      else estado_(hoja, f, motivo);
    } else if (puesta && t === puesta) {
      if (ahora < t) estado_(hoja, f, textoProgramado_(t));
      else tareas.push([f, function () { publicar_(hoja, f, t, ahora); }]);
    } else if (ahora >= t) {
      tareas.push([f, function () { publicar_(hoja, f, t, ahora); }]);
    } else if (puesta || (p.getProperty('PROGRAMAR') === 'si' && p.getProperty('NOPROG_' + f.id) !== String(t))) {
      if (t - ahora >= ANTELACION_MS) tareas.push([f, function () { programar_(hoja, f, t); }]);
      else if (puesta) tareas.push([f, function () { desprogramar_(hoja, f, 'Aprobado. Se estrenará a su hora'); }]);
      else estado_(hoja, f, 'Aprobado. Se estrenará a su hora');
    } else {
      estado_(hoja, f, 'Aprobado. Se estrenará a su hora');
    }
  });
  if (!tareas.length) return;

  try {
    exigirCanal_();
  } catch (e) {
    tareas.forEach(function (x) { estado_(hoja, x[0], 'No se ha podido estrenar: ' + e.message); });
    throw e;
  }
  let fallo = null;
  tareas.forEach(function (x) {
    try { x[1](); } catch (e) { fallo = e; estado_(hoja, x[0], 'Error: ' + e.message); }
  });
  if (fallo) throw fallo;
}

/** Deja el vídeo privado y con fecha de estreno en YouTube. Si YouTube no lo admite, vuelve a oculto. */
function programar_(hoja, f, t) {
  const p = PropertiesService.getUserProperties();
  const v = buscar_(hoja, f);
  if (!v) return;
  const ya = v.status.publishAt ? Date.parse(v.status.publishAt) : null;
  if (ya === t) { p.setProperty('PROG_' + f.id, String(t)); estado_(hoja, f, textoProgramado_(t)); return; }
  if (ya && !p.getProperty('PROG_' + f.id)) { estado_(hoja, f, 'Ya está programado en YouTube Studio'); return; }
  if (!sigueAprobado_(hoja, f)) return;

  p.setProperty('PROG_' + f.id, '1'); // Aún sin confirmar: si algo se corta, se vuelve a intentar.
  let error = '';
  try {
    cambiarEstado_(v, 'private', t);
  } catch (e) {
    error = e.message;
  }
  // Se mira cómo ha quedado de verdad. YouTube puede tardar unos segundos en mostrarlo.
  let d = leerVideo_(f.id);
  for (let i = 0; i < 5 && !error && Date.parse(d.status.publishAt || '') !== t; i++) {
    Utilities.sleep(3000);
    d = leerVideo_(f.id);
  }
  if (Date.parse(d.status.publishAt || '') === t) {
    p.setProperty('PROG_' + f.id, String(t));
    estado_(hoja, f, textoProgramado_(t));
    return;
  }

  // No se ha podido: se deja en oculto, sin fecha en YouTube, y lo estrenará este programa a su hora.
  if (d.status.privacyStatus !== 'unlisted' && d.status.privacyStatus !== 'public') cambiarEstado_(d, 'unlisted');
  p.deleteProperty('PROG_' + f.id);
  p.setProperty('NOPROG_' + f.id, String(t));
  estado_(hoja, f, 'Aprobado. Se estrenará a su hora (YouTube no dejó programarlo' + (error ? ': ' + error : '') + ')');
}

/** Devuelve a oculto un vídeo que programó este programa. */
function desprogramar_(hoja, f, texto) {
  const v = leerVideo_(f.id);
  if (v.status.privacyStatus === 'public') texto = 'Público';
  else if (v.status.publishAt) cambiarEstado_(v, 'unlisted');
  PropertiesService.getUserProperties().deleteProperty('PROG_' + f.id);
  estado_(hoja, f, texto);
}

/** Llegada la hora: comprueba que YouTube lo ha estrenado o, si no estaba programado, lo hace público. */
function publicar_(hoja, f, t, ahora) {
  const p = PropertiesService.getUserProperties();
  const puesta = Number(p.getProperty('PROG_' + f.id)) || null;
  const v = buscar_(hoja, f);
  if (!v) return;
  if (v.status.publishAt && !puesta) { estado_(hoja, f, 'Ya está programado en YouTube Studio'); return; }
  if (puesta === t && ahora - t < ESPERA_MS) return;
  if (ahora - t > MARGEN_MS) { desprogramar_(hoja, f, 'La fecha ya pasó. Pon una nueva'); return; }
  if (!sigueAprobado_(hoja, f)) return;

  const r = cambiarEstado_(v, 'public');
  p.deleteProperty('PROG_' + f.id);
  estado_(hoja, f, r.status.privacyStatus === 'public'
    ? 'Público desde ' + Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd HH:mm')
    : 'YouTube no lo ha hecho público. Revísalo en Studio');
}

/** Lee el vídeo si se puede tocar. Si no, lo explica en la hoja y devuelve null. */
function buscar_(hoja, f) {
  const v = ((yt_('get', 'videos', { part: 'snippet,status', id: f.id }).items) || [])[0];
  if (!v || v.snippet.channelId !== CANAL) { estado_(hoja, f, 'No encuentro este vídeo en tu canal'); return null; }
  if (v.status.privacyStatus === 'public') {
    PropertiesService.getUserProperties().deleteProperty('PROG_' + f.id);
    estado_(hoja, f, 'Público');
    return null;
  }
  if (v.status.uploadStatus !== 'processed') { estado_(hoja, f, 'YouTube aún lo está procesando'); return null; }
  return v;
}

/** Última lectura de la casilla y la fecha, justo antes de cambiar nada. */
function sigueAprobado_(hoja, f) {
  return hoja.getRange(f.n, COL.ID).getValue() === f.id && hoja.getRange(f.n, COL.APROBADO).getValue() === true &&
    fecha_(hoja.getRange(f.n, COL.FECHA).getValue()) === fecha_(f.fecha);
}

/** Cambia la visibilidad y reenvía los demás ajustes, porque YouTube borra los que no recibe. */
function cambiarEstado_(v, visibilidad, t) {
  const status = { privacyStatus: visibilidad };
  if (t) status.publishAt = new Date(t).toISOString();
  ['embeddable', 'license', 'publicStatsViewable', 'selfDeclaredMadeForKids', 'containsSyntheticMedia'].forEach(function (k) {
    if (v.status[k] !== undefined && v.status[k] !== null) status[k] = v.status[k];
  });
  return yt_('put', 'videos', { part: 'status' }, { id: v.id, status: status });
}

/** Quita de YouTube las fechas que puso este programa. Devuelve un aviso si alguna no se ha podido quitar. */
function desprogramarTodo_() {
  const p = PropertiesService.getUserProperties();
  const mal = [];
  conCandado_(function () {
    const hoja = hoja_();
    leerFilas_(hoja).forEach(function (f) {
      if (!p.getProperty('PROG_' + f.id)) return;
      try { desprogramar_(hoja, f, 'Parado. Ya no está programado'); } catch (e) { mal.push(f.id); }
    });
  });
  return mal.length ? '\n\nATENCIÓN: estos vídeos pueden seguir programados en YouTube. Revísalos en Studio: ' + mal.join(', ') : '';
}

function textoProgramado_(t) {
  return 'Programado en YouTube: ' + new Date(t + 9 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');
}

/* ---------- Ayudas ---------- */

function exigirCanal_() {
  const canales = (yt_('get', 'channels', { part: 'id', mine: true }).items) || [];
  if (!canales.some(function (c) { return c.id === CANAL; })) {
    throw new Error('El canal conectado no es Doors Not Desks. No se ha cambiado nada en YouTube.');
  }
}

/** Últimos 50 vídeos subidos al canal, incluidos los ocultos. */
function videosDelCanal_() {
  const lista = 'UU' + CANAL.slice(2);
  const ids = ((yt_('get', 'playlistItems', { part: 'contentDetails', playlistId: lista, maxResults: 50 }).items) || [])
    .map(function (i) { return i.contentDetails.videoId; });
  if (!ids.length) return [];
  return ((yt_('get', 'videos', { part: 'snippet,status', id: ids.join(',') }).items) || [])
    .filter(function (v) { return v.snippet.channelId === CANAL; });
}

/** Lee plan.json. Descarta cualquier dato con un formato inesperado. */
function leerPlan_() {
  const plan = {};
  const r = UrlFetchApp.fetch(REPO + 'plan.json', { muteHttpExceptions: true });
  if (r.getResponseCode() !== 200) return plan;
  let datos;
  try { datos = JSON.parse(r.getContentText('UTF-8')); } catch (e) { return plan; }
  if (!Array.isArray(datos)) return plan;
  datos.forEach(function (d) {
    if (!d || typeof d.titulo !== 'string') return;
    if (!/^subtitulos\/[a-z0-9-]+\.srt$/.test(d.subtitulos)) return;
    plan[d.titulo] = { subtitulos: d.subtitulos, fecha: fecha_(d.fecha) === null ? '' : d.fecha };
  });
  return plan;
}

function hoja_() {
  const libro = SpreadsheetApp.getActiveSpreadsheet();
  let hoja = libro.getSheetByName(HOJA);
  if (!hoja) {
    hoja = libro.insertSheet(HOJA);
    hoja.getRange(1, 1, 1, CABECERA.length).setValues([CABECERA]).setFontWeight('bold');
    hoja.setFrozenRows(1);
    hoja.setColumnWidth(COL.TITULO, 380);
    hoja.setColumnWidth(COL.FECHA, 170);
    hoja.setColumnWidth(COL.SUBS, 220);
    hoja.setColumnWidth(COL.ESTADO, 300);
  }
  if (!hoja.getRange(1, COL.IDIOMA).getValue()) hoja.getRange(1, COL.IDIOMA).setValue('Idioma').setFontWeight('bold');
  return hoja;
}

function leerFilas_(hoja) {
  const ultima = hoja.getLastRow();
  if (ultima < 2) return [];
  return hoja.getRange(2, 1, ultima - 1, CABECERA.length).getValues().map(function (r, i) {
    return { n: i + 2, id: String(r[1]), fecha: r[2], aprobado: r[3], subs: String(r[4]), estado: String(r[5]) };
  }).filter(function (f) { return /^[A-Za-z0-9_-]{11}$/.test(f.id); });
}

/** Convierte "2027-01-05 23:00" (hora de Tokio) en milisegundos, o null. */
function fecha_(x) {
  const m = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)$/.exec(String(x).trim());
  if (!m) return null;
  const d = new Date(m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' + m[5] + ':00+09:00');
  if (isNaN(d.getTime())) return null;
  // Rechaza fechas imposibles, como el 31 de febrero.
  return new Date(d.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 16) === m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' + m[5]
    ? d.getTime() : null;
}

function estado_(hoja, f, texto) {
  if (f.estado !== texto) hoja.getRange(f.n, COL.ESTADO).setValue(texto);
}

function visibilidad_(v) {
  if (v.status.publishAt) return 'programado';
  return { public: 'público', unlisted: 'oculto', private: 'privado' }[v.status.privacyStatus] || v.status.privacyStatus;
}

/** Evita que un texto se interprete como fórmula. */
function textoSeguro_(t) {
  return /^[=+\-@]/.test(t) ? "'" + t : t;
}

function conCandado_(tarea) {
  const candado = LockService.getDocumentLock();
  if (!candado.tryLock(30000)) return;
  try { tarea(); SpreadsheetApp.flush(); } finally { candado.releaseLock(); }
}

function borrarActivadores_() {
  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
}

function avisar_(texto) {
  SpreadsheetApp.getUi().alert('Doors Not Desks', texto, SpreadsheetApp.getUi().ButtonSet.OK);
}
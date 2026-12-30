// Service worker de Casalu: lo pone tools/publicar.py en lugar del de Godot.
//
// El juego se abre siempre de la copia guardada (tambien sin internet) y, por detras, se mira si hay
// otra version. La nueva se baja entera a un sitio aparte y se comprueba archivo a archivo; solo si
// esta completa pasa a ser la actual. Asi nunca se mezclan dos versiones ni queda una a medias.
// index.version.json (lo escribe publicar.py): {"version": "0.3.0", "files": {"index.pck": "<sha256>"},
// "parts": {"index.pck": [["<huella>", bytes], ...]}}. Con los trozos, al actualizar solo se baja lo
// que ha cambiado; lo demas se copia de la version guardada.
const INFO = 'index.version.json';
const APP = 'Casalu-app-';
const STATE = 'Casalu-estado';
const PAGE = 'index.html';
const FIRST = 'Casalu-primera'; // lo que bajo la pagina la primera vez (primera_carga.js)
const FIRST_WAIT = 15 * 60 * 1000;
const MAX_RANGES = 160;

const pinned = new Map(); // pagina abierta -> su version
let checking = null;

async function current() {
	const r = await (await caches.open(STATE)).match('actual');
	return r ? r.text() : '';
}

async function sha(buffer) {
	const h = await crypto.subtle.digest('SHA-256', buffer);
	return Array.from(new Uint8Array(h), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Lo que la pagina ya bajo la primera vez, si es de esta version. Si aun lo esta bajando, se deja
 * para cuando avise: nunca se baja dos veces a la vez. */
async function fromPage(name, want) {
	if (!(name === 'index.pck' || name === 'index.wasm') || !await caches.has(FIRST)) {
		return null;
	}
	const first = await caches.open(FIRST);
	const since = await first.match('bajando');
	const hit = await first.match(name);
	if (!hit) {
		if (since && Date.now() - Number(await since.text()) < FIRST_WAIT) {
			throw new Error('la pagina aun lo esta bajando');
		}
		return null;
	}
	const body = await hit.arrayBuffer();
	return await sha(body) === want ? answer(body, hit) : null;
}

function answer(body, from) {
	return new Response(body, { headers: { 'Content-Type': from.headers.get('Content-Type') || '' } });
}

/** `name` hecho con los trozos que ya habia en la version de antes y solo los nuevos de la red.
 * null = no se puede (o no compensa): se baja entero. */
async function patched(name, info, known, before) {
	const parts = info.parts && info.parts[name];
	const old = known && known.parts && known.parts[name];
	const base = parts && old ? await before.match(name) : null;
	if (!base) {
		return null;
	}
	const had = new Map();
	let at = 0;
	for (const [id, size] of old) {
		had.set(id, at);
		at += size;
	}
	const from = new Uint8Array(await base.arrayBuffer());
	const out = new Uint8Array(parts.reduce((n, p) => n + p[1], 0));
	const missing = []; // [desde, hasta) de lo que hay que pedir, junto si va seguido
	at = 0;
	for (const [id, size] of parts) {
		if (had.has(id)) {
			out.set(from.subarray(had.get(id), had.get(id) + size), at);
		} else if (missing.length && at - missing[missing.length - 1][1] < 65536) {
			missing[missing.length - 1][1] = at + size;
		} else {
			missing.push([at, at + size]);
		}
		at += size;
	}
	if (missing.length > MAX_RANGES || missing.reduce((n, m) => n + m[1] - m[0], 0) > out.length * 0.7) {
		return null;
	}
	const ask = async () => {
		for (let m = missing.pop(); m; m = missing.pop()) {
			const r = await fetch(name, { cache: 'no-store', headers: { Range: `bytes=${m[0]}-${m[1] - 1}` } });
			if (r.status !== 206) {
				throw new Error('sin trozos');
			}
			out.set(new Uint8Array(await r.arrayBuffer()), m[0]);
		}
	};
	await Promise.all([ask(), ask(), ask(), ask()]);
	return await sha(out.buffer) === info.files[name] ? answer(out.buffer, base) : null;
}

/** Baja lo que falte de la version publicada. Devuelve true si hay una nueva lista. */
async function update() {
	const info = await (await fetch(INFO, { cache: 'no-store' })).json();
	const old = await current();
	if (info.version === old) {
		return false;
	}
	const next = await caches.open(APP + info.version);
	const before = old ? await caches.open(APP + old) : null;
	const saved = before ? await before.match(INFO) : null;
	const known = saved ? await saved.json() : null;
	const had = known ? known.files : {};
	for (const name of Object.keys(info.files)) {
		if (await next.match(name)) {
			continue; // de un intento anterior, ya comprobado
		}
		if (had[name] === info.files[name]) {
			const same = await before.match(name);
			if (same) {
				await next.put(name, same); // no ha cambiado: no se vuelve a bajar
				continue;
			}
		}
		const mine = old ? await patched(name, info, known, before).catch(() => null) : await fromPage(name, info.files[name]);
		if (mine) {
			await next.put(name, mine);
			continue;
		}
		const r = await fetch(name, { cache: 'no-cache' });
		const body = await r.arrayBuffer();
		if (!r.ok || await sha(body) !== info.files[name]) {
			throw new Error(name + ' aun no es el de la version ' + info.version);
		}
		await next.put(name, new Response(body, { headers: { 'Content-Type': r.headers.get('Content-Type') || '' } }));
	}
	await next.put(INFO, new Response(JSON.stringify(info)));
	await (await caches.open(STATE)).put('actual', new Response(info.version));
	await caches.delete(FIRST);
	for (const c of await self.clients.matchAll({ includeUncontrolled: true })) {
		c.postMessage({ casalu: old ? 'nueva' : 'lista', version: info.version });
	}
	return true;
}

function check() {
	if (checking === null) {
		checking = update().catch(() => false).finally(() => {
			checking = null;
		});
	}
	return checking;
}

/** Las versiones que ya no abre nadie. */
async function tidy(keep) {
	for (const key of await caches.keys()) {
		if ((key.startsWith(APP) && key !== APP + keep) || key.startsWith('Casalu-sw-cache-')) {
			await caches.delete(key);
		}
	}
}

async function open(event) {
	const version = await current();
	if (version) {
		const page = await (await caches.open(APP + version)).match(PAGE);
		if (page) {
			pinned.set(event.resultingClientId, version);
			event.waitUntil(tidy(version).then(check));
			return page;
		}
	}
	event.waitUntil(check());
	return fetch(event.request);
}

async function file(event, name) {
	const version = pinned.get(event.clientId) || await current();
	if (version) {
		const hit = await (await caches.open(APP + version)).match(name);
		if (hit) {
			return hit;
		}
	}
	return fetch(event.request);
}

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
	event.waitUntil(self.clients.claim());
	event.waitUntil(current().then(tidy).then(check));
});

self.addEventListener('fetch', (event) => {
	const url = new URL(event.request.url);
	const scope = new URL(self.registration.scope);
	if (event.request.method !== 'GET' || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) {
		return;
	}
	const name = url.pathname.slice(scope.pathname.length);
	if (event.request.mode === 'navigate') {
		if (name === '' || name === PAGE) {
			event.respondWith(open(event));
		}
	} else if (name.startsWith('index.') && name !== INFO) {
		event.respondWith(file(event, name));
	}
});

self.addEventListener('message', (event) => {
	if (event.data === 'mirar') {
		event.waitUntil(check());
	}
});

import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { createServer } from 'vite';

let server;
let createPeerOptions;
let createPeerServers;

before(async () => {
  server = await createServer({
    root: fileURLToPath(new URL('../', import.meta.url)),
    configFile: false,
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  });
  ({ createPeerOptions, createPeerServers } = await server.ssrLoadModule('/src/sync/peerOptions.ts'));
});

after(async () => { await server?.close(); });

test('Без настроек сохраняется стандартный публичный сервер PeerJS', () => {
  assert.deepEqual(createPeerOptions({}), { debug: 1 });
  assert.deepEqual(createPeerOptions({ VITE_PEER_HOST: ' ', VITE_PEER_ICE_SERVERS: '' }), { debug: 1 });
});

test('Свой PeerServer использует заданный домен, путь и HTTPS', () => {
  assert.deepEqual(createPeerOptions({
    VITE_PEER_HOST: 'peer.example.ru',
    VITE_PEER_PATH: '/peerjs',
  }), { debug: 1, host: 'peer.example.ru', port: 443, path: '/peerjs', secure: true });
});

test('TLS можно явно включить на нестандартном порту и выключить для локального сервера', () => {
  const base = { VITE_PEER_HOST: 'peer.example.ru', VITE_PEER_PORT: '8443' };
  assert.equal(createPeerOptions({ ...base, VITE_PEER_SECURE: 'true' }).secure, true);
  assert.equal(createPeerOptions({ ...base, VITE_PEER_PORT: '9000', VITE_PEER_SECURE: 'false' }).secure, false);
});

test('Собственный ICE-список полностью заменяет стандартный, пустой массив отключает внешние ICE-серверы', () => {
  const iceServers = [
    { urls: 'stun:turn.example.ru:3478' },
    { urls: ['turn:turn.example.ru:3478?transport=udp', 'turn:turn.example.ru:3478?transport=tcp'], username: 'quiz', credential: 'example' },
  ];
  assert.deepEqual(createPeerOptions({ VITE_PEER_ICE_SERVERS: JSON.stringify(iceServers) }).config, { iceServers });
  assert.deepEqual(createPeerOptions({ VITE_PEER_ICE_SERVERS: '[]' }).config, { iceServers: [] });
});

test('Ошибки конфигурации обнаруживаются без молчаливого отката на публичную инфраструктуру', () => {
  for (const port of ['0', '65536', '1.5', 'not-a-port']) {
    assert.throws(() => createPeerOptions({ VITE_PEER_HOST: 'peer.example.ru', VITE_PEER_PORT: port }), /VITE_PEER_PORT/);
  }
  assert.throws(() => createPeerOptions({ VITE_PEER_SECURE: 'yes' }), /VITE_PEER_SECURE/);
  for (const json of ['{', '{}', '[null]', '[{"urls":[]}]', '[{"urls":"https://example.ru"}]', '[{"urls":"turn:example.ru","credential":1}]']) {
    assert.throws(() => createPeerOptions({ VITE_PEER_ICE_SERVERS: json }), /VITE_PEER_ICE_SERVERS/);
  }
});

test('Резервный сервер включён по умолчанию, отключается пустым адресом и допускает переопределение', () => {
  const defaults = createPeerServers({});
  assert.deepEqual(defaults.map((s) => s.id), ['primary', 'backup']);
  assert.deepEqual(defaults[0].options, { debug: 1 });
  assert.deepEqual(defaults[1].options, {
    debug: 1, host: 'peerjs.untill.proxydns.com', port: 443, path: '/peerjs', secure: true,
  });
  assert.equal(createPeerServers({ VITE_PEER_BACKUP_HOST: '' }).length, 1);
  assert.equal(createPeerServers({ VITE_PEER_BACKUP_HOST: ' ' }).length, 1);
  assert.equal(createPeerServers({ VITE_PEER_BACKUP_HOST: 'peerjs.untill.proxydns.com' })[1].options.path, '/peerjs');
  const servers = createPeerServers({
    VITE_PEER_HOST: 'primary.example.ru',
    VITE_PEER_PATH: '/peerjs',
    VITE_PEER_BACKUP_HOST: 'backup.example.ru',
    VITE_PEER_BACKUP_PORT: '8443',
    VITE_PEER_BACKUP_PATH: '/other-path',
    VITE_PEER_BACKUP_SECURE: 'true',
    VITE_PEER_ICE_SERVERS: '[]',
  });
  assert.deepEqual(servers.map((s) => s.id), ['primary', 'backup']);
  assert.equal(servers[0].options.host, 'primary.example.ru');
  assert.deepEqual(servers[1].options, {
    debug: 1, host: 'backup.example.ru', port: 8443, path: '/other-path', secure: true, config: { iceServers: [] },
  });
  assert.deepEqual(servers[0].options.config, servers[1].options.config);
});

test('Одинаковые адреса, включая публичный сервер и завершающий слеш, не дублируют комнату', () => {
  assert.equal(createPeerServers({ VITE_PEER_BACKUP_HOST: '0.peerjs.com' }).length, 1);
  assert.equal(createPeerServers({
    VITE_PEER_HOST: 'PEER.example.ru', VITE_PEER_PATH: '/peerjs',
    VITE_PEER_BACKUP_HOST: 'peer.example.ru', VITE_PEER_BACKUP_PATH: '/peerjs/',
  }).length, 1);
});

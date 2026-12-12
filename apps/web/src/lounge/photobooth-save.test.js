import {expect, test} from 'bun:test';
import {savePhotobooth, writableBooks} from './photobooth-save.js';

const midnight = new Date('2026-12-12T17:00:00Z');
const photo = new Blob(['photo'], {type: 'image/png'});
const compressed = new Blob(['smaller'], {type: 'image/webp'});
const options = {userId: 'author', encode: async () => ({blob: compressed})};

test('a writable shared book on a later page is offered, a read-only book is not', async () => {
  const personal = {id: 'a', kind: 'personal', capabilities: {canCreateEntry: true}};
  const shared = {id: 'b', kind: 'shared', capabilities: {canCreateEntry: true}};
  const pages = {
    '/v1/journals': {items: [personal, {capabilities: {canCreateEntry: false}}], nextCursor: 'more&books'},
    '/v1/journals?cursor=more%26books': {items: [shared], nextCursor: null},
  };
  expect(await writableBooks(async path => pages[path])).toEqual([personal, shared]);
});

test('an expired or switched journal session never starts a draft or sends the photo', async () => {
  for(const session of [null, {user: {id: 'other'}}]) {
    const paths = [];
    const request = async path => {
      paths.push(path);
      if(!session) throw Object.assign(new Error('Unauthorized'), {status: 401});
      return session;
    };
    await expect(savePhotobooth(request, photo, 'book', midnight, options)).rejects.toThrow();
    expect(paths).toEqual(['/v1/me']);
  }
});

function journal(failPath) {
  const calls = [];
  async function request(path, {method, body, revision} = {}) {
    if(path === '/v1/me') return {user: {id: 'author'}};
    calls.push({path, method, body, revision});
    if(path === failPath) throw new Error('Upload or revision failed');
    if(path === '/v1/journals/shared/entries') return {id: 'draft', revision: 7};
    if(path === '/v1/entries/draft/media') return {id: 'asset'};
  }
  return {request, calls};
}

test('the chosen book gets a draft dated in Jakarta, updated with just the uploaded image', async () => {
  const {request, calls} = journal();
  await savePhotobooth(request, photo, 'shared', midnight, options);
  const fields = {title: 'Photobooth', entryDate: '2026-12-13', timezone: 'Asia/Jakarta'};
  const style = {paper: 'plain', font: 'sans'};
  expect(calls).toEqual([
    {path: '/v1/journals/shared/entries', method: 'POST', revision: undefined,
      body: {id: expect.any(String), ...fields, document: {schemaVersion: 1, style, blocks: []}}},
    {path: '/v1/entries/draft/media', method: 'POST', body: undefined, revision: undefined},
    {path: '/v1/media/asset/content', method: 'PUT', body: compressed, revision: undefined},
    {path: '/v1/entries/draft', method: 'PUT', revision: 7,
      body: {...fields, document: {schemaVersion: 1, style, blocks: [{type: 'image', assetId: 'asset', caption: ''}]}}},
  ]);
});

test('reservation, upload and revision failures report an incomplete draft, not success', async () => {
  for(const path of ['/v1/entries/draft/media', '/v1/media/asset/content', '/v1/entries/draft']) {
    const {request, calls} = journal(path);
    await expect(savePhotobooth(request, photo, 'shared', midnight, options)).rejects.toThrow('Draf Photobooth sudah dibuat');
    const failed = calls.findIndex(call => call.path === path);
    const cleanup = calls.slice(failed + 1).map(call => `${call.method} ${call.path}`);
    expect(cleanup).toEqual(path.endsWith('/media') ? [] : ['DELETE /v1/media/asset']);
  }
});

import {compress} from '../lib/compress.ts';

const timezone = 'Asia/Jakarta';
export const jakartaDate = now => new Intl.DateTimeFormat('sv-SE', {timeZone: timezone}).format(now);

export async function writableBooks(request, signal) {
  const books = [];
  let cursor;
  do {
    const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
    const page = await request(`/v1/journals${query}`, {signal});
    for(const book of page.items) if(book.capabilities.canCreateEntry) books.push(book);
    cursor = page.nextCursor;
  } while(cursor);
  return books;
}

// Prepare locally first. From the moment a draft is created, a failed request
// can leave a visible, incomplete entry, so never silently start another one.
export async function savePhotobooth(request, blob, bookId, now = new Date(), {userId, signal, encode = compress} = {}) {
  const {user} = await request('/v1/me', {signal});
  if(user.id !== userId) throw new Error('Akun Jurnal berubah. Foto belum dikirim.');
  const file = new File([blob], 'photobooth.png', {type: blob.type});
  const photo = await encode(file, () => {});
  if(photo.blob.size > 10 * 1024 * 1024) throw new Error('Ukuran foto melebihi 10 MiB.');
  const entry = {
    title: 'Photobooth', entryDate: jakartaDate(now), timezone,
    document: {schemaVersion: 1, style: {paper: 'plain', font: 'sans'}, blocks: []},
  };
  const draft = await request(`/v1/journals/${bookId}/entries`, {
    method: 'POST', body: {id: crypto.randomUUID(), ...entry}, signal,
  });
  let asset;
  try {
    const path = `/v1/entries/${draft.id}`;
    asset = await request(`${path}/media`, {method: 'POST', signal});
    await request(`/v1/media/${asset.id}/content`, {method: 'PUT', body: photo.blob, signal});
    const blocks = [{type: 'image', assetId: asset.id, caption: ''}];
    await request(path, {
      method: 'PUT', revision: draft.revision, signal,
      body: {...entry, document: {...entry.document, blocks}},
    });
  } catch(cause) {
    // Like the editor, discard unattached media. The API protects attached assets
    // if the final write succeeded but its response was lost.
    if(asset) void request(`/v1/media/${asset.id}`, {method: 'DELETE'}).catch(() => {});
    throw new Error('Draf Photobooth sudah dibuat, tetapi foto mungkin belum tersimpan. Periksa draf di Jurnal.', {cause});
  }
}

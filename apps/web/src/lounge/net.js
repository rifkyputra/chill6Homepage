// Island room connection: one WebSocket to the owner's room on journal-api, reconnecting with backoff.
// The login cookie travels with the upgrade (same site); nothing secret is stored or put in the URL.
const FINAL = new Set(['removed','full','replaced','abuse']);

export const apiBase = (import.meta.env.VITE_JOURNAL_API_URL || 'https://journal-api.chill6.space').replace(/\/$/,'');

/** journal-api request with the login cookie. Returns the Response; throws with an Indonesian message when it fails. */
export async function api(path,{method='GET',body}={}) {
  const headers = new Headers(), blob = body instanceof Blob;
  if(body !== undefined) headers.set('Content-Type',blob ? (body.type || 'application/gzip') : 'application/json');
  let response;
  try {response = await fetch(`${apiBase}${path}`,{method,headers,credentials:'include',cache:'no-store',referrerPolicy:'no-referrer',body:body === undefined ? undefined : blob ? body : JSON.stringify(body)});}
  catch {throw Object.assign(new Error('Koneksi terputus. Coba lagi.'),{status:0});}
  if(!response.ok) {
    const payload = await response.json().catch(() => null);
    throw Object.assign(new Error(payload?.error?.message || 'Permintaan gagal. Coba lagi.'),{status:response.status,code:payload?.error?.code});
  }
  return response;
}
export const json = async (path,options) => {const response = await api(path,options); return response.status === 204 ? null : response.json();};

export class Room {
  constructor(owner,{onMessage,onStatus}) {
    this.owner = owner; this.onMessage = onMessage; this.onStatus = onStatus;
    this.socket = null; this.closed = false; this.retry = 0; this.timer = 0; this.failures = 0;
    this.lastPresence = -Infinity;
  }
  connect(hello) {
    this.hello = hello; this.reason = undefined;
    this.resetPresence();
    const url = `${apiBase.replace(/^http/,'ws')}/v1/lounge/islands/${encodeURIComponent(this.owner)}/room`;
    const socket = this.socket = new WebSocket(url);
    this.onStatus('connecting');
    socket.onopen = () => {
      if(this.socket !== socket) return;
      this.retry = 0; this.failures = 0; socket.opened = true; this.send(hello); this.onStatus('open');
    };
    socket.onmessage = event => {
      if(this.socket !== socket) return;
      let message; try {message = JSON.parse(event.data);} catch {return;}
      if(message?.t === 'bye') this.reason = message.reason;
      this.onMessage(message);
    };
    socket.onclose = () => {
      if(this.socket !== socket) return;
      this.socket = null;
      // A refused upgrade (no login, not invited) never opens and its HTTP status is invisible to the page: stop after three.
      if(!socket.opened && ++this.failures >= 3) this.reason ??= 'unreachable';
      if(this.closed || FINAL.has(this.reason) || this.reason === 'unreachable') {this.onStatus('closed',this.reason); return;}
      // Back off 1, 2, 4 … 15 s so a server restart or a flaky network does not hammer the room.
      this.onStatus('reconnecting');
      this.timer = setTimeout(() => this.connect(this.hello),Math.min(15000,1000*2**this.retry++));
    };
  }
  send(message) {
    if(this.socket?.readyState !== WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify(message)); return true;
  }
  // Coordinates can coincide across scenes. Force a fresh report without bypassing the worker's rate limit.
  resetPresence() {this.sentPresence = '';}
  /** Position updates: only when changed, and at most `perSecond` times a second. */
  presence(p,yaw,moving,perSecond) {
    const now = performance.now(), key = `${p.map(v => v.toFixed(2))}|${yaw.toFixed(2)}|${moving}`;
    if(key === this.sentPresence || now-this.lastPresence < 1000/perSecond) return;
    if(this.send({t:'presence',p:p.map(v => Math.round(v*100)/100),yaw:Math.round(yaw*100)/100,moving})) {this.sentPresence = key; this.lastPresence = now;}
  }
  close() {this.closed = true; clearTimeout(this.timer); this.socket?.close(1000); this.socket = null;}
}

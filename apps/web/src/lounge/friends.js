// Teman tab in Pengaturan: who may visit your island, whose islands you may visit, and who is here now.
export function createFriends(panel) {
  const state = {me:null,visiting:null,guests:[],visits:[],roster:[],status:'closed',error:null};
  let actions = {};
  const $ = selector => panel.querySelector(selector);
  const item = (text,buttonText,onClick,disabled=false) => {
    const li = document.createElement('li'), name = document.createElement('span'); name.textContent = text; li.append(name);
    if(buttonText) {const button = document.createElement('button'); button.className = 'secondary small'; button.textContent = buttonText; button.disabled = disabled; button.addEventListener('click',onClick); li.append(button);}
    return li;
  };
  function render() {
    $('#friends-out').hidden = Boolean(state.me); $('#friends-in').hidden = !state.me;
    if(!state.me) return;
    $('#friends-me').textContent = `@${state.me.username}`;
    $('#friends-where').textContent = state.visiting ? `Berkunjung ke pulau @${state.visiting}` : 'Di pulaumu sendiri';
    $('#friends-home').hidden = !state.visiting;
    const live = {open:`Terhubung · ${state.roster.length || 1} orang di pulau`,connecting:'Menghubungkan…',reconnecting:'Koneksi terputus, menghubungkan lagi…',closed:'Tidak terhubung'}[state.status] ?? '';
    $('#friends-status').textContent = state.error ? `${live} · ${state.error}` : live;
    $('#friends-here').replaceChildren(...state.roster.map(player => item(player.username === state.me.username ? `@${player.username} (kamu)` : `@${player.username}${player.role === 'owner' ? ' · pemilik' : ''}`)));
    $('#guest-list').replaceChildren(...state.guests.map(guest => item(`@${guest.username}`,'Hapus',async () => {
      try {await actions.remove(guest.username); await actions.refresh();} catch(error) {update({error:error.message});}
    })));
    $('#guest-empty').hidden = state.guests.length > 0;
    $('#guest-empty').textContent = 'Undang sampai 5 teman.';
    $('#visit-list').replaceChildren(...state.visits.map(visit => item(`@${visit.owner}${visit.updatedAt ? '' : ' · belum membagikan pulau'}`,state.visiting === visit.owner ? 'Di sini' : 'Kunjungi',() => actions.visit(visit.owner),state.visiting === visit.owner || !visit.updatedAt)));
    $('#visit-empty').hidden = state.visits.length > 0;
  }
  function update(patch) {Object.assign(state,patch); render();}
  $('#guest-form').addEventListener('submit',async event => {
    event.preventDefault();
    const input = $('#guest-username'), username = input.value.trim().replace(/^@/,'').toLowerCase();
    if(!username) return;
    try {await actions.add(username); input.value = ''; await actions.refresh();} catch(error) {update({error:error.message});}
  });
  $('#friends-home').addEventListener('click',() => actions.home());
  return {
    on(handlers) {actions = handlers;},
    render: update,
    refresh: () => actions.refresh?.(),
  };
}

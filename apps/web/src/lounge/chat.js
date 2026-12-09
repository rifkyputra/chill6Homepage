// Chat panel: opened from the button under Pengaturan, only while connected to an island room.
// Messages are rendered as text (never HTML) and kept only in this tab.
export function createChat({button,panel,log,form,input,badge,close}) {
  let send = () => {}, unread = 0, you = null;
  const setUnread = n => {unread = n; badge.textContent = n > 9 ? '9+' : String(n); badge.hidden = n === 0;};
  const open = () => {panel.hidden = false; button.setAttribute('aria-expanded','true'); setUnread(0); input.focus(); log.scrollTop = log.scrollHeight;};
  const hide = (restore = true) => {panel.hidden = true; button.setAttribute('aria-expanded','false'); if(restore) button.focus();};
  function line({username,text,at},mine) {
    const item = document.createElement('li'); item.className = mine ? 'mine' : '';
    const name = document.createElement('strong'); name.textContent = mine ? 'Kamu' : `@${username}`;
    const body = document.createElement('span'); body.textContent = text;
    const time = document.createElement('time'); if(Number.isFinite(at)) {time.dateTime = new Date(at).toISOString(); time.textContent = new Date(at).toLocaleTimeString('id-ID',{hour:'2-digit',minute:'2-digit'});}
    item.append(name,time,body); log.append(item);
    while(log.children.length > 50) log.firstChild.remove();
    log.scrollTop = log.scrollHeight;
  }
  button.addEventListener('click',() => panel.hidden ? open() : hide());
  close.addEventListener('click',() => hide());
  panel.addEventListener('keydown',event => {if(event.key === 'Escape') {event.stopPropagation(); hide();}});
  form.addEventListener('submit',event => {
    event.preventDefault();
    const text = input.value.trim();
    if(!text) return;
    send(text); input.value = '';
  });
  return {
    onSend(fn) {send = fn;},
    enabled(on) {button.hidden = !on; if(!on) hide(false);},
    clear() {log.replaceChildren(); setUnread(0);},
    history(list,me) {you = me; log.replaceChildren(); for(const message of list) line(message,message.id === you);},
    add(message,mine) {line(message,mine); if(panel.hidden && !mine) setUnread(unread+1);},
  };
}

// A door claim outlives individual walks and poses. Online, arrival is only a request.
export function createDoor(changePlace) {
  return {
    target: null,
    inside: false,
    request(target,online) {
      this.target = target;
      if(online === null) this.grant(target.id);
    },
    grant(id) {
      if(this.inside || this.target?.id !== id) return;
      this.inside = true;
      changePlace(true);
    },
    leave() {
      this.target = null;
      if(!this.inside) return;
      this.inside = false;
      changePlace(false);
    },
  };
}

export default {
  label: ctx => ctx.inside() ? ctx.rules.actions.enter.releaseLabel : null,
  run(ctx,target) {
    if(ctx.inside()) {ctx.cancelDoor(); return;}
    const point = ctx.approach(target);
    if(!point || !ctx.walker.goTo(point,() => {
      ctx.walker.stop();
      const online = ctx.online();
      if(online === false) {ctx.notice('Koneksi pulau belum siap. Coba lagi.'); return;}
      ctx.door.request(target,online);
    })) ctx.notice('Pintu belum bisa dijangkau.');
    ctx.redraw();
  },
  occupying: ctx => ctx.door.target,
  denied(ctx,message) {
    ctx.cancelDoor();
    ctx.notice(message.reason === 'invalid' ? 'Rumah belum tersedia di server ini.' : 'Rumah sedang penuh.');
  },
  remote(ctx,puppet,target) {puppet.indoors = Boolean(target);},
};

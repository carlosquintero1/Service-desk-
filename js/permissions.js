/* permissions.js — Control real de permisos (no solo ocultar botones). Todo servicio llama a need() antes de actuar. */
ITSM.Perm={
  map:{
    solicitante:['ticket.create','ticket.view','ticket.comment'],
    encargado:['ticket.view','ticket.comment','ticket.status','ticket.resolve','ticket.close','ticket.cancel','ticket.evidence','reassign.request','team.status.own'],
    coordinador:['ticket.view','ticket.comment','ticket.status','ticket.resolve','ticket.close','ticket.cancel','ticket.priority','ticket.reassign','ticket.evidence','team.view','team.status'],
    supervisor:['ticket.view','ans.view'],
    admin:['*']},
  has(p,u=ITSM.user){const l=u&&this.map[u.role];return !!l&&(l.includes('*')||l.includes(p))},
  need(p,u=ITSM.user){if(!this.has(p,u))throw new Error('Acceso denegado: falta el permiso '+p)}
};

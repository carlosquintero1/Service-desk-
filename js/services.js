
/* services.js
   Lógica de negocio de ServiceDesk ITSM.
   Persistencia mediante Firebase Firestore.
*/

(() => {

    const D = () => ITSM.Data;
    const P = ITSM.Perm;

    const FLOW = {
        Nuevo: ['Asignado', 'Cancelado'],
        Asignado: ['En atención', 'Cancelado'],
        'En atención': ['En espera', 'Resuelto', 'Cancelado'],
        'En espera': ['En atención', 'Cancelado'],
        Resuelto: ['Cerrado'],
        Cerrado: [],
        Cancelado: []
    };

    const OPEN = ['Asignado', 'En atención', 'En espera'];

    // --------------------------------------------------
    // SERVICIO DE CORREO SIMULADO
    // --------------------------------------------------

    ITSM.Email = {

        async send({ to, from, subject, body, t }) {

            return await D().add('mails', {
                to,
                from: from || 'servicedesk@demo.local',
                subject: `[${t.codigo}] ${subject}`,
                body,
                ticketId: t.id,
                fecha: new Date()
            });

        }

    };

    // --------------------------------------------------
    // SERVICIOS PRINCIPALES
    // --------------------------------------------------

    const S = ITSM.Svc = {

        // ----------------------------------------------
        // CONSULTAS
        // ----------------------------------------------

        users(role) {
            return D().all('users').filter(u => u.role === role);
        },

        owner(t) {
            return D().get('users', t.solicitanteId);
        },

        techUser(t) {

            const tech = t.encargadoId
                ? D().get('techs', t.encargadoId)
                : null;

            return tech
                ? D().get('users', tech.userId)
                : null;
        },

        parties(t) {
            return [S.owner(t), S.techUser(t)].filter(Boolean);
        },

        active(id) {

            return D().all('tickets').filter(t =>
                t.encargadoId === id &&
                OPEN.includes(t.estado)
            ).length;

        },

        visible(u) {

            const tickets = D().all('tickets');

            if (u.role === 'solicitante') {
                return tickets.filter(t =>
                    t.solicitanteId === u.id
                );
            }

            if (u.role === 'encargado') {
                return tickets.filter(t =>
                    t.encargadoId === u.techId
                );
            }

            return tickets;
        },

        canSee(u, t) {
            return S.visible(u).some(x => x.id === t.id);
        },

        mine(u, t) {
            return u.role !== 'encargado' ||
                t.encargadoId === u.techId;
        },

        // ----------------------------------------------
        // ANS
        // ----------------------------------------------

        setAns(t) {

            const config = ITSM.cfg.ans[t.tipo];

            if (!config || !config[t.prioridad]) {
                throw new Error('No existe configuración ANS para este ticket');
            }

            const [resp, resol] = config[t.prioridad];

            t.ans = {
                respMin: resp,
                resMin: resol,
                tipo: t.tipo,
                prioridad: t.prioridad
            };

        },

        // ----------------------------------------------
        // PERSISTIR TICKET
        // ----------------------------------------------

        async saveTicket(t) {
            return await D().update('tickets', t);
        },

        // ----------------------------------------------
        // CORREO, NOTIFICACIONES E HISTORIAL
        // ----------------------------------------------

        async event(t, u, accion, msg, to = []) {

            if (!Array.isArray(t.historial)) {
                t.historial = [];
            }

            t.historial.push({
                fecha: new Date(),
                usuario: u ? u.name : 'Sistema',
                rol: u ? u.role : 'sistema',
                accion,
                detalle: msg
            });

            const recipients = to.filter((x, index, arr) =>
                x &&
                (!u || x.id !== u.id) &&
                arr.findIndex(y => y && y.id === x.id) === index
            );

            for (const recipient of recipients) {

                await D().add('notifs', {
                    userId: recipient.id,
                    ticketId: t.id,
                    accion,
                    msg: `${t.codigo}: ${msg}`,
                    fecha: new Date(),
                    leida: false
                });

                await ITSM.Email.send({
                    to: recipient.email,
                    from: u && u.email,
                    subject: accion,
                    t,
                    body:
                        `${msg}\n\n` +
                        `Código: ${t.codigo}\n` +
                        `Prioridad: ${t.prioridad}\n` +
                        `Categoría: ${t.categoria}\n` +
                        `Ubicación: ${t.ubicacion}\n` +
                        `ANS de resolución: ${t.ans.resMin / 60} h`
                });

            }

            await S.saveTicket(t);

        },

        // ----------------------------------------------
        // CREAR TICKET
        // ----------------------------------------------

        async create(f, u) {

            P.need('ticket.create', u);

            const solicitante = D().get(
                'users',
                f.solicitanteId || u.id
            );

            if (!solicitante) {
                throw new Error('No se encontró el solicitante');
            }

            if (!f.titulo || !f.descripcion || !f.ubicacion) {
                throw new Error('Complete los campos obligatorios');
            }

            const prefix = ITSM.cfg.prefix[f.tipo];

            if (!prefix) {
                throw new Error('Tipo de ticket no válido');
            }

            const codigo = await D().code(prefix);

            const evidencias = Array.isArray(f.archivos) && f.archivos.length
                ? await S.stageEvidence(f.archivos, u)
                : [];

            const ticket = await D().add('tickets', {

                codigo,

                titulo: f.titulo.trim(),
                descripcion: f.descripcion.trim(),

                tipo: f.tipo,
                categoria: f.categoria,
                prioridad: f.prioridad,

                solicitanteId: solicitante.id,
                solicitanteNombre: solicitante.name,
                correoSolicitante: f.correo || solicitante.email,

                ubicacion: f.ubicacion.trim(),

                fechaCreacion: new Date(),

                encargadoId: null,
                encargadoNombre: null,

                estado: 'Nuevo',
                enCola: false,

                historial: [],
                comentarios: [],
                evidencias,
                pausas: [],
                ansPrev: [],

                fechaRespuesta: null,
                fechaResolucion: null,
                fechaCierre: null,
                fechaCancel: null,

                solucion: null,
                calificacion: null,

                demo: false

            });

            S.setAns(ticket);

            await S.event(
                ticket,
                u,
                'Creación',
                `Ticket creado (${ticket.tipo}, prioridad ${ticket.prioridad})`,
                [solicitante, ...S.users('coordinador')]
            );

            if (evidencias.length) {
                await S.event(
                    ticket,
                    u,
                    'Evidencia',
                    `Se adjuntaron ${evidencias.length} archivo(s)`,
                    [solicitante]
                );
            } else if (f.evidencia) {
                await S.evidence(ticket, f.evidencia, u, true);
            }

            await S.autoAssign(ticket);

            return ticket;

        },

        // ----------------------------------------------
        // ASIGNACIÓN AUTOMÁTICA
        // ----------------------------------------------

        async autoAssign(t) {

            const hour = new Date().getHours();

            const candidates = D().all('techs')
                .filter(x =>
                    x.status === 'Disponible' &&
                    hour >= x.shift[0] &&
                    hour < x.shift[1] &&
                    S.active(x.id) < x.cap
                )
                .sort((a, b) => {

                    const specialtyA = a.spec === t.categoria ? 1 : 0;
                    const specialtyB = b.spec === t.categoria ? 1 : 0;

                    return specialtyB - specialtyA ||
                        S.active(a.id) - S.active(b.id);

                });

            if (!candidates.length) {

                t.enCola = true;

                await S.event(
                    t,
                    null,
                    'Cola de pendientes',
                    'Sin encargado disponible: el ticket queda en cola',
                    S.users('coordinador')
                );

                return null;

            }

            return await S.assign(
                t,
                candidates[0],
                null,
                'Asignación automática'
            );

        },

        // ----------------------------------------------
        // ASIGNAR TICKET
        // ----------------------------------------------

        async assign(t, tech, u, why) {

            const technician = D().get('users', tech.userId);

            if (!technician) {
                throw new Error('No se encontró el usuario encargado');
            }

            const previous = t.encargadoNombre;

            t.encargadoId = tech.id;
            t.encargadoNombre = technician.name;
            t.enCola = false;

            if (t.estado === 'Nuevo') {
                t.estado = 'Asignado';
            }

            await S.event(
                t,
                u,
                previous ? 'Reasignación' : 'Asignación',
                `${why}${previous
                    ? `: ${previous} → ${technician.name}`
                    : `: asignado a ${technician.name}`}`,
                [technician, S.owner(t)]
            );

            return t;

        },

        // ----------------------------------------------
        // REASIGNAR TICKET
        // ----------------------------------------------

        async reassign(t, techId, motivo, u) {

            P.need('ticket.reassign', u);

            if (!motivo || !motivo.trim()) {
                throw new Error('Indique el motivo de la reasignación');
            }

            const tech = D().get('techs', techId);

            if (!tech) {
                throw new Error('Seleccione un encargado');
            }

            if (tech.id === t.encargadoId) {
                throw new Error('El ticket ya está asignado a ese encargado');
            }

            if (tech.status !== 'Disponible') {
                throw new Error('El encargado no está disponible');
            }

            if (S.active(tech.id) >= tech.cap) {
                throw new Error('El encargado alcanzó su capacidad máxima');
            }

            await S.assign(
                t,
                tech,
                u,
                `Reasignación (motivo: ${motivo})`
            );

            const requests = D().all('reassign').filter(r =>
                r.ticketId === t.id &&
                r.estado === 'Pendiente'
            );

            for (const request of requests) {

                request.estado = 'Aprobada';

                await D().update('reassign', request);

            }

            return t;

        },

        // ----------------------------------------------
        // SOLICITAR REASIGNACIÓN
        // ----------------------------------------------

        async requestReassign(t, motivo, u) {

            P.need('reassign.request', u);

            if (!motivo || !motivo.trim()) {
                throw new Error('Indique el motivo de la solicitud');
            }

            await D().add('reassign', {
                ticketId: t.id,
                motivo,
                por: u.name,
                usuarioId: u.id,
                fecha: new Date(),
                estado: 'Pendiente'
            });

            await S.event(
                t,
                u,
                'Solicitud de reasignación',
                `${u.name} solicita reasignar: ${motivo}`,
                S.users('coordinador')
            );

        },

        // ----------------------------------------------
        // CAMBIAR ESTADO
        // ----------------------------------------------

        async move(t, to, u, x = {}) {

            const permissions = {
                'En atención': 'ticket.status',
                'En espera': 'ticket.status',
                Resuelto: 'ticket.resolve',
                Cerrado: 'ticket.close',
                Cancelado: 'ticket.cancel'
            };

            const permission = permissions[to];

            if (!permission) {
                throw new Error('Estado de destino no válido');
            }

            P.need(permission, u);

            if (!S.mine(u, t)) {
                throw new Error('El ticket no está asignado a usted');
            }

            if (!FLOW[t.estado] || !FLOW[t.estado].includes(to)) {
                throw new Error(
                    `Transición no permitida: ${t.estado} → ${to}`
                );
            }

            if (
                ['En espera', 'Resuelto', 'Cancelado'].includes(to) &&
                !x.motivo
            ) {
                throw new Error('Debe indicar el detalle o motivo');
            }

            const now = new Date();
            const from = t.estado;

            if (from === 'En espera') {

                const pause = t.pausas[t.pausas.length - 1];

                if (pause && !pause.fin) {
                    pause.fin = now;
                }

            }

            if (to === 'En espera') {

                t.pausas.push({
                    inicio: now,
                    fin: null,
                    motivo: x.motivo,
                    usuario: u.name
                });

            }

            if (to === 'En atención' && !t.fechaRespuesta) {
                t.fechaRespuesta = now;
            }

            if (to === 'Resuelto') {
                t.fechaResolucion = now;
                t.solucion = x.motivo;
            }

            if (to === 'Cerrado') {
                t.fechaCierre = now;
            }

            if (to === 'Cancelado') {
                t.fechaCancel = now;
            }

            t.estado = to;

            await S.event(
                t,
                u,
                'Cambio de estado',
                `${from} → ${to}${x.motivo ? ': ' + x.motivo : ''}` +
                `${to === 'Cerrado'
                    ? '. Ya puede calificar el servicio'
                    : ''}`,
                S.parties(t)
            );

            return t;

        },

        // ----------------------------------------------
        // CAMBIAR PRIORIDAD
        // ----------------------------------------------

        async setPriority(t, priority, u) {

            P.need('ticket.priority', u);

            if (priority === t.prioridad) {
                throw new Error('El ticket ya tiene esa prioridad');
            }

            if (!ITSM.cfg.ans[t.tipo] ||
                !ITSM.cfg.ans[t.tipo][priority]) {
                throw new Error('Prioridad no válida');
            }

            const old = t.prioridad;

            t.ansPrev.push({
                ...t.ans,
                reemplazado: new Date()
            });

            t.prioridad = priority;

            S.setAns(t);

            await S.event(
                t,
                u,
                'Cambio de prioridad',
                `${old} → ${priority}. ANS recalculado ` +
                `(resolución ${t.ans.resMin / 60} h)`,
                S.parties(t)
            );

            return t;

        },

        // ----------------------------------------------
        // DISPONIBILIDAD DE ENCARGADOS
        // ----------------------------------------------

        async setTechStatus(id, status, u) {

            P.need(
                u.role === 'encargado'
                    ? 'team.status.own'
                    : 'team.status',
                u
            );

            const tech = D().get('techs', id);

            if (!tech) {
                throw new Error('Encargado no encontrado');
            }

            if (
                u.role === 'encargado' &&
                u.techId !== id
            ) {
                throw new Error('Solo puede cambiar su propia disponibilidad');
            }

            const allowed = [
                'Disponible',
                'Ocupado',
                'Ausente'
            ];

            if (!allowed.includes(status)) {
                throw new Error('Estado de disponibilidad no válido');
            }

            tech.status = status;

            await D().update('techs', tech);

            return tech;

        },

        // ----------------------------------------------
        // COMENTARIOS
        // ----------------------------------------------

        async comment(t, text, u) {

            P.need('ticket.comment', u);

            if (!text || text.trim().length < 3) {
                throw new Error('El comentario es muy corto');
            }

            t.comentarios.push({
                id: t.comentarios.length + 1,
                ticketId: t.id,
                usuarioId: u.id,
                usuario: u.name,
                rol: u.role,
                fecha: new Date(),
                contenido: text.trim()
            });

            await S.event(
                t,
                u,
                'Comentario',
                `Nuevo comentario de ${u.name}`,
                S.parties(t)
            );

            return t;

        },

        // ----------------------------------------------
        // EVIDENCIAS
        // ----------------------------------------------

        async stageEvidence(files, u) {

            const storage = ITSM.Firebase && ITSM.Firebase.storage;

            if (!storage) {
                throw new Error('Firebase Storage no está disponible.');
            }

            const allowed = /\.(jpe?g|png|pdf|txt)$/i;
            const staged = [];

            for (const file of files) {

                if (!file || !allowed.test(file.name || '')) {
                    throw new Error(
                        'Adjunte jpg, jpeg, png, pdf o txt.'
                    );
                }

                if (file.size > 8 * 1024 * 1024) {
                    throw new Error(
                        `"${file.name}" supera el límite de 8 MB.`
                    );
                }

                const safe = String(file.name)
                    .replace(/[^\w.\- ]+/g, '_')
                    .slice(0, 120);

                const path =
                    `evidencias/${u.id}/${Date.now()}_${safe}`;

                const ref = storage.ref(path);

                await ref.put(file, {
                    contentType: file.type || 'application/octet-stream'
                });

                const url = await ref.getDownloadURL();
                const kb = file.size / 1024;

                staged.push({
                    nombreArchivo: file.name,
                    extension: (file.name.split('.').pop() || '')
                        .toUpperCase(),
                    tamano: file.size < 1024
                        ? `${file.size} B`
                        : kb < 1024
                            ? `${kb.toFixed(1)} KB`
                            : `${(kb / 1024).toFixed(1)} MB`,
                    fecha: new Date(),
                    usuario: u ? u.name : 'Sistema',
                    almacenamiento: 'Firebase Storage',
                    url,
                    ruta: path,
                    tipo: file.type || ''
                });
            }

            return staged;

        },

        async evidence(t, name, u, skip) {

            if (!skip) {
                P.need('ticket.evidence', u);
            }

            if (!name ||
                !/^[\w\-. ]+\.(jpg|jpeg|png|pdf|txt)$/i.test(name)) {
                throw new Error(
                    'Nombre inválido. Ejemplo: foto_terminal.jpg'
                );
            }

            const extension = name.split('.').pop().toUpperCase();

            t.evidencias.push({

                nombreArchivo: name,
                extension,

                tamano: 'No disponible',
                fecha: new Date(),

                usuario: u ? u.name : 'Sistema',
                almacenamiento: 'Registro simulado'

            });

            await S.event(
                t,
                u,
                'Evidencia',
                `Evidencia registrada: ${name}`,
                S.parties(t)
            );

            return t;

        },

        // ----------------------------------------------
        // CALIFICACIÓN
        // ----------------------------------------------

        async rate(t, n, txt, u) {

            if (
                u.role !== 'solicitante' ||
                t.solicitanteId !== u.id
            ) {
                throw new Error(
                    'Solo el solicitante puede calificar su ticket'
                );
            }

            if (t.estado !== 'Cerrado' || t.calificacion) {
                throw new Error(
                    'Este ticket no admite calificación'
                );
            }

            if (!Number.isInteger(n) || n < 1 || n > 5) {
                throw new Error('La calificación debe estar entre 1 y 5');
            }

            t.calificacion = {
                estrellas: n,
                comentario: txt || '',
                fecha: new Date()
            };

            await S.event(
                t,
                u,
                'Calificación',
                `${n} estrellas${txt ? ': ' + txt : ''}`,
                [
                    S.techUser(t),
                    ...S.users('coordinador')
                ]
            );

            return t;

        }

    };

    console.log('Servicios ITSM conectados a Firestore');

})();

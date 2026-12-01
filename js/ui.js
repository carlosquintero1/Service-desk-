
/* ui.js — Interfaz ITSM conectada a Firebase Authentication y Firestore.
   Las operaciones de negocio se ejecutan mediante ITSM.Svc.
*/

(() => {
    const D = () => ITSM.Data;
    const S = ITSM.Svc;
    const P = ITSM.Perm;
    const ANS = ITSM.ANS;
    const U = () => ITSM.user;
    const $ = s => document.querySelector(s);

    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
    }[c]));

    const fmt = d => d
        ? new Date(d).toLocaleString('es-CO', {
            dateStyle: 'short',
            timeStyle: 'short'
        })
        : '—';

    const STATES = [
        'Nuevo', 'Asignado', 'En atención', 'En espera',
        'Resuelto', 'Cerrado', 'Cancelado'
    ];

    const P4 = ['Baja', 'Media', 'Alta', 'Crítica'];

    const BS = {
        Nuevo: 'secondary',
        Asignado: 'info',
        'En atención': 'primary',
        'En espera': 'warning',
        Resuelto: 'success',
        Cerrado: 'dark border',
        Cancelado: 'danger'
    };

    const PR = {
        Baja: 'secondary',
        Media: 'info',
        Alta: 'warning',
        'Crítica': 'danger'
    };

    const st = {
        view: 'dashboard',
        arg: null,
        q: '',
        f: '',
        k: '',
        tab: 'in',
        nav: '',
        unread: false,
        bn: 0
    };

    const MENU = [
        ['dashboard', 'Dashboard', 'speedometer2', null],
        ['tickets', 'Tickets', 'card-list', 'ticket.view'],
        ['create', 'Crear ticket', 'plus-circle', 'ticket.create'],
        ['notifs', 'Notificaciones', 'bell', null],
        ['mail', 'Correo simulado', 'envelope', null],
        ['config', 'Configuración', 'gear', 'demo.manage']
    ];

    /*
      Acceso rápido a las ocho cuentas de demostración.
      Las contraseñas se validan en Firebase Authentication.
      No se guardan en Firestore.
    */
    const DEMO_LOGIN = {
        'admin.demo': {
            email: 'ana.admin@demo.local',
            pass: 'Admin123',
            role: 'admin'
        },
        'solicitante.demo': {
            email: 'sergio@demo.local',
            pass: 'Sol123',
            role: 'solicitante'
        },
        'encargado.demo': {
            email: 'carlos.mantenimiento@demo.local',
            pass: 'Enc123',
            role: 'encargado'
        },
        'coordinador.demo': {
            email: 'clara.coordinacion@demo.local',
            pass: 'Coord123',
            role: 'coordinador'
        },
        'supervisor.demo': {
            email: 'sofia.ans@demo.local',
            pass: 'Ans123',
            role: 'supervisor'
        },
        'luisa.demo': {
            email: 'luisa.redes@demo.local',
            pass: 'Enc123',
            role: 'encargado'
        },
        'mario.demo': {
            email: 'mario.software@demo.local',
            pass: 'Enc123',
            role: 'encargado'
        },
        'paula.demo': {
            email: 'paula@demo.local',
            pass: 'Sol123',
            role: 'solicitante'
        }
    };

    let sessionLoading = false;
    let charts = [];

    const toast = (m, ok = true) => {
        const container = $('#toasts');

        if (!container) {
            console[ok ? 'log' : 'error'](m);
            return;
        }

        const e = document.createElement('div');

        e.className = `tst ${ok ? 'ok' : 'err'}`;

        e.innerHTML = `
            <i class="bi bi-${ok
                ? 'check-circle-fill'
                : 'exclamation-octagon-fill'}"></i>
            <div>
                <b>${ok ? 'Listo' : 'No se pudo completar'}</b>
                <span>${esc(m)}</span>
            </div>
            <button aria-label="Cerrar">×</button>
            <i class="tbar"></i>
        `;

        e.querySelector('button').onclick = () => e.remove();

        container.append(e);

        setTimeout(() => e.remove(), 4200);
    };

    const ask = m => {
        const v = (prompt(m) || '').trim();

        if (v.length < 5) {
            throw new Error('Debe ingresar al menos 5 caracteres.');
        }

        return v;
    };

    const badge = (c, t) =>
        `<span class="badge text-bg-${c}">${esc(t)}</span>`;

    const bar = a => `
        <div class="progress" style="height:7px">
            <div class="progress-bar bg-${a.level}"
                style="width:${Math.min(a.pct, 100)}%">
            </div>
        </div>
        <small class="text-${a.level}">
            ${Math.floor(a.pct)} % · ${a.label}
        </small>
    `;

    const opt = a => a.map(x =>
        `<option>${esc(x)}</option>`
    ).join('');

    const OPENS = t =>
        ['Nuevo', 'Asignado', 'En atención', 'En espera']
            .includes(t.estado);

    const KF = {
        all: () => true,
        open: OPENS,
        work: t => t.estado === 'En atención',
        wait: t => t.estado === 'En espera',
        crit: t => OPENS(t) && t.prioridad === 'Crítica',
        near: t => OPENS(t) && ANS.info(t).level === 'warning',
        late: t => OPENS(t) && ANS.info(t).level === 'danger',
        queue: t => t.enCola,
        done: t => !!t.fechaResolucion
    };

    const KN = {
        all: 'Todos',
        open: 'Abiertos',
        work: 'En atención',
        wait: 'En espera',
        crit: 'Críticos',
        near: 'ANS en riesgo',
        late: 'ANS vencidos',
        queue: 'Sin asignar',
        done: 'Resueltos'
    };

    const ICO = {
        attend: 'play-circle',
        wait: 'pause-circle',
        resolve: 'check2-circle',
        close: 'archive',
        cancel: 'x-circle',
        reqre: 'arrow-left-right',
        comment: 'chat-left-text',
        evid: 'paperclip',
        rate: 'star'
    };

    const empty = (ic, t, d, cta) => `
        <div class="empty">
            <i class="bi bi-${ic}"></i>
            <h5>${t}</h5>
            <p>${d}</p>
            ${cta || ''}
        </div>
    `;

    const ring = a => `
        <div class="ring"
            style="--p:${Math.min(a.pct, 100)};--c:var(--${a.level})">
            <b>${Math.floor(a.pct)}%</b>
            <small>${a.label}</small>
        </div>
    `;

    const spark = T => {
        const d = Array.from({ length: 7 }, (_, i) => {
            const s = new Date();

            s.setHours(0, 0, 0, 0);
            s.setDate(s.getDate() - 6 + i);

            return T.filter(t =>
                new Date(t.fechaCreacion) >= s &&
                new Date(t.fechaCreacion) < new Date(+s + 864e5)
            ).length;
        });

        const m = Math.max(1, ...d);

        return `
            <svg class="spark" viewBox="0 0 70 24"
                preserveAspectRatio="none">
                <polyline points="${d.map((v, i) =>
                    `${i * 11.6},${22 - v / m * 20}`
                ).join(' ')}"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="2"
                    stroke-linecap="round"
                    stroke-linejoin="round"/>
            </svg>
        `;
    };

    const countUp = el => {
        const n = +el.dataset.n;

        if (!n || matchMedia(
            '(prefers-reduced-motion:reduce)'
        ).matches) return;

        const t0 = performance.now();

        (function f(t) {
            const p = Math.min(1, (t - t0) / 900);

            el.textContent = Math.round(
                n * (1 - Math.pow(1 - p, 3))
            );

            if (p < 1) requestAnimationFrame(f);
        })(t0);
    };

    const TITLES = {
        dashboard: 'Dashboard',
        tickets: 'Tickets',
        create: 'Nuevo ticket',
        detail: 'Detalle del ticket',
        notifs: 'Notificaciones',
        mail: 'Correo simulado',
        config: 'Configuración'
    };

    const ini = n =>
        String(n || '').split(' ').map(w => w[0])
            .slice(0, 2).join('');

    /* -------------------------------------------------
       SESIÓN Y AUTENTICACIÓN FIREBASE
    ------------------------------------------------- */

    function loginView(error = '') {
        const accounts = Object.entries(DEMO_LOGIN);

        $('#app').innerHTML = `
            <div class="welcome">
                <section class="w-left">
                    <div class="logo">
                        <i class="bi bi-hdd-network"></i>
                    </div>

                    <span class="pill">
                        <i class="bi bi-circle-fill"></i>
                        Plataforma operativa
                    </span>

                    <h1>ITIL Service<br><em>Desk</em></h1>

                    <p>
                        Gestione incidentes, solicitudes y problemas
                        con seguimiento de ANS en tiempo laboral,
                        asignación inteligente y trazabilidad completa.
                    </p>

                    <div class="w-stats">
                        <div><b>5</b><span>roles con permisos</span></div>
                        <div><b>3</b><span>tipos de ticket</span></div>
                        <div><b>80 / 100 %</b><span>alertas de ANS</span></div>
                    </div>
                </section>

                <form id="fl" class="glass w-panel" novalidate>
                    <h3>Bienvenido de nuevo</h3>

                    <p class="muted">
                        Ingrese con una cuenta de demostración.
                    </p>

                    ${error ? `
                        <div class="alert alert-danger">${esc(error)}</div>
                    ` : ''}

                    <label>Usuario o correo electrónico</label>

                    <div class="fld">
                        <i class="bi bi-person"></i>
                        <input id="lu" autocomplete="username"
                            placeholder="usuario o correo">
                    </div>

                    <label>Contraseña</label>

                    <div class="fld">
                        <i class="bi bi-lock"></i>
                        <input id="lp" type="password"
                            autocomplete="current-password"
                            placeholder="Contraseña">
                    </div>

                    <button type="submit"
                        class="btn btn-primary w-100 justify-content-center mt-3">
                        <i class="bi bi-box-arrow-in-right"></i>
                        Iniciar sesión
                    </button>

                    <div class="demo-acc">
                        <small class="muted">
                            Cuentas ficticias: clic para autocompletar
                        </small>

                        ${accounts.map(([user, account]) => `
                            <a data-fill="${user}">
                                <i class="bi bi-person-circle"></i>
                                <span>${user}</span>
                                <em>${account.role}</em>
                            </a>
                        `).join('')}
                    </div>

                    <small class="muted env">
                        <i class="bi bi-cloud-check"></i>
                        Autenticación mediante Firebase.
                    </small>
                </form>
            </div>
        `;
    }

    async function loadUserData(authUser) {
        if (!authUser) {
            ITSM.user = null;
            D().db.users = [];
            D().db.techs = [];
            D().db.tickets = [];
            D().db.notifs = [];
            D().db.mails = [];
            D().db.reassign = [];

            st.view = 'dashboard';
            st.arg = null;

            render();
            return;
        }

        if (sessionLoading) return;

        sessionLoading = true;

        try {
            await D().loadAll();

            let profile = D().get('users', authUser.uid);

            if (!profile) {
                profile = D().all('users').find(
                    x => x.uid === authUser.uid ||
                         x.email === authUser.email
                );
            }

            if (!profile) {
                throw new Error(
                    'La cuenta está autenticada, pero no tiene un perfil registrado en Firestore.'
                );
            }

            if (profile.estado === 'Inactivo' || profile.estado === false) {
                throw new Error('Esta cuenta se encuentra inactiva.');
            }

            ITSM.user = {
                ...profile,
                id: authUser.uid,
                uid: authUser.uid,
                email: authUser.email || profile.email
            };

            st.view = 'dashboard';
            st.arg = null;
            st.q = '';
            st.f = '';
            st.k = '';

            await ANS.check();

            render();

            toast('Sesión iniciada correctamente.');
        } catch (error) {
            console.error('Error cargando el perfil:', error);

            ITSM.user = null;

            try {
                await ITSM.Firebase.auth.signOut();
            } catch (signOutError) {
                console.error(signOutError);
            }

            loginView(error.message);
        } finally {
            sessionLoading = false;
        }
    }

    /* -------------------------------------------------
       ACCIONES
    ------------------------------------------------- */

    const A = {
        async logout() {
            await ITSM.Firebase.auth.signOut();
            return 'Sesión cerrada correctamente.';
        },

        attend: t => S.move(t, 'En atención', U()),

        wait: t => S.move(t, 'En espera', U(), {
            motivo: ask(
                'Causa de la pausa (ej.: Esperando información del solicitante)'
            )
        }),

        resolve: t => S.move(t, 'Resuelto', U(), {
            motivo: ask('Descripción de la solución')
        }),

        close: t => S.move(t, 'Cerrado', U()),

        async cancel(t) {
            const motivo = ask('Motivo de la cancelación');

            if (!confirm('¿Cancelar este ticket? No se puede deshacer.')) {
                return 'Operación abortada';
            }

            await S.move(t, 'Cancelado', U(), { motivo });

            return 'Ticket cancelado.';
        },

        reqre: t => S.requestReassign(
            t,
            ask('Motivo de la solicitud de reasignación'),
            U()
        ),

        prio: t => S.setPriority(
            t,
            $('#np').value,
            U()
        ),

        reassign: t => S.reassign(
            t,
            $('#nt').value,
            $('#rm').value.trim(),
            U()
        ),

        comment: t => S.comment(
            t,
            $('#cm').value.trim(),
            U()
        ),

        evid: t => S.evidence(
            t,
            ask('Nombre de archivo (ej.: foto_terminal.jpg)'),
            U()
        ),

        rate: t => S.rate(
            t,
            +$('#rs').value,
            $('#rc').value.trim(),
            U()
        ),

        async read(t, el) {
            const n = D().get('notifs', el.dataset.id);

            if (!n) return '';

            if (!n.leida) {
                await D().update('notifs', n.id, {
                    leida: true
                });
            }

            if (n.ticketId) {
                st.arg = n.ticketId;
                st.view = 'detail';
            }

            return '';
        },

        async readall() {
            const notifications = D().all('notifs').filter(
                n => n.userId === U().id && !n.leida
            );

            for (const n of notifications) {
                await D().update('notifs', n.id, {
                    leida: true
                });
            }

            return 'Notificaciones marcadas como leídas.';
        },

        tab(t, el) {
            st.tab = el.dataset.tab;
            return '';
        },

        async demo() {
            P.need('demo.manage');

            await ITSM.Demo.generate();

            return 'Datos demo generados correctamente.';
        },

        async reset() {
            P.need('demo.manage');

            if (!confirm(
                '¿Restablecer los datos demo? Se eliminarán los tickets, notificaciones y correos de demostración.'
            )) {
                return '';
            }

            await ITSM.Demo.reset();

            return 'Datos demo restablecidos.';
        }
    };

    async function run(fn) {
        try {
            const message = await fn();

            if (U()) {
                await ANS.check();
            }

            render();

            if (message !== '') {
                toast(message || 'Acción realizada correctamente.');
            }
        } catch (error) {
            console.error('Error ejecutando acción ITSM:', error);

            toast(
                error.message || 'No se pudo completar la operación.',
                false
            );
        }
    }

    function go(v, a) {
        const m = MENU.find(x => x[0] === v);

        try {
            if (m && m[3]) P.need(m[3]);

            if (v === 'detail') {
                P.need('ticket.view');
            }
        } catch (error) {
            toast(error.message, false);
            v = 'dashboard';
        }

        if (st.view === 'create' && v !== 'create') {
            clearDraft();
        }

        st.view = v;
        st.arg = a || null;

        render();
    }

    /* -------------------------------------------------
       ESTRUCTURA GENERAL
    ------------------------------------------------- */

    function bell() {
        const b = $('#bell');

        if (!b || !U()) return;

        const n = D().all('notifs').filter(
            x => x.userId === U().id && !x.leida
        ).length;

        b.textContent = n > 99 ? '99+' : n;
        b.style.display = n ? '' : 'none';

        if (b.closest('a')) {
            b.closest('a').classList.toggle(
                'ring-on',
                n > 0 && n !== st.bn
            );
        }

        st.bn = n;
    }

    function render() {
        const u = U();

        if (!u) {
            loginView();
            return;
        }

        const lab = {
            tickets: u.role === 'solicitante'
                ? 'Mis tickets'
                : u.role === 'encargado'
                    ? 'Mis asignados'
                    : 'Tickets'
        };

        const on = st.view === 'detail' ? 'tickets' : st.view;

        $('#app').innerHTML = `
            <div class="fwrap">
                <header class="top">
                    <div class="tp usr">
                        <span class="av">${esc(ini(u.name))}</span>

                        <div>
                            <b>Bienvenido, ${esc(
                                String(u.name || '').split(' ')[0]
                            )}</b>

                            <small class="text-capitalize">
                                ${esc(u.role)} · ${TITLES[st.view] || ''}
                            </small>
                        </div>
                    </div>

                    <div class="tp gsearch">
                        <i class="bi bi-search"></i>
                        <input id="gs"
                            placeholder="Buscar tickets por código, título o solicitante"
                            autocomplete="off">
                        <kbd>/</kbd>
                    </div>

                    <div class="tp tools">
                        ${P.has('ticket.create', u) && st.view !== 'create' ? `
                            <button class="btn btn-primary btn-sm"
                                data-go="create">
                                <i class="bi bi-plus-lg"></i>
                                Nuevo ticket
                            </button>
                        ` : ''}

                        <a data-go="notifs" class="ibtn"
                            title="Notificaciones">
                            <i class="bi bi-bell"></i>
                            <span id="bell"></span>
                        </a>
                    </div>
                </header>

                <nav class="rail">
                    ${MENU.filter(m =>
                        !m[3] || P.has(m[3], u)
                    ).map(m => `
                        <a class="${on === m[0] ? 'on' : ''}"
                            data-go="${m[0]}">
                            <i class="bi bi-${m[2]}"></i>
                            <span>${lab[m[0]] || m[1]}</span>
                        </a>
                    `).join('')}

                    <hr>

                    <a data-act="logout">
                        <i class="bi bi-box-arrow-right"></i>
                        <span>Cerrar sesión</span>
                    </a>
                </nav>

                <main id="view" class="panel"></main>
            </div>
        `;

        bell();

        const views = {
            dashboard,
            tickets,
            create,
            detail,
            notifs,
            mail,
            config
        };

        (views[st.view] || dashboard)();

        const nav = st.view + st.arg;
        const first = nav !== st.nav;

        st.nav = nav;

        if (first) {
            document.querySelectorAll(
                '#view h4,#view .hero,#view .kpi,#view .card'
            ).forEach((e, i) => {
                e.classList.add('rise');
                e.style.setProperty('--i', Math.min(i, 12));
            });

            document.querySelectorAll('[data-n]').forEach(countUp);
        }
    }

    /* -------------------------------------------------
       DASHBOARD
    ------------------------------------------------- */

    function drawCharts(T) {
        charts.forEach(c => c.destroy());
        charts = [];

        const mk = (id, type, key, labels) => {
            const canvas = $('#' + id);

            if (!canvas) return;

            charts.push(new Chart(canvas, {
                type,
                data: {
                    labels,
                    datasets: [{
                        data: labels.map(label =>
                            T.filter(t => t[key] === label).length
                        ),
                        backgroundColor: [
                            '#60a5fa',
                            '#4f8cff',
                            '#818cf8',
                            '#34d399',
                            '#22d3ee',
                            '#64748b',
                            '#f87171'
                        ],
                        borderWidth: 0,
                        borderRadius: 8
                    }]
                },
                options: {
                    maintainAspectRatio: false,
                    plugins: {
                        legend: {
                            display: type === 'doughnut',
                            labels: { color: '#cbd5e1' }
                        }
                    },
                    scales: type === 'bar' ? {
                        x: {
                            ticks: { color: '#8b97ad' },
                            grid: { display: false }
                        },
                        y: {
                            ticks: {
                                color: '#8b97ad',
                                precision: 0
                            },
                            grid: {
                                color: 'rgba(255,255,255,.06)'
                            }
                        }
                    } : {}
                }
            }));
        };

        mk('c1', 'doughnut', 'estado', STATES);
        mk('c2', 'bar', 'tipo', Object.keys(ITSM.cfg.prefix));
        mk('c3', 'bar', 'prioridad', P4);
    }

    function dashboard() {
        const u = U();
        const T = S.visible(u);
        const open = T.filter(OPENS);
        const A_ = t => ANS.info(t);

        const near = open.filter(KF.near).length;
        const late = open.filter(KF.late).length;

        const done = T.filter(t => t.fechaResolucion);

        const met = done.filter(t => A_(t).pct < 100).length;

        const cp = done.length
            ? Math.round(met / done.length * 100) + ' %'
            : '—';

        const rt = T.filter(t => t.calificacion);

        const avg = rt.length
            ? (
                rt.reduce(
                    (s, t) => s + t.calificacion.estrellas,
                    0
                ) / rt.length
            ).toFixed(1) + ' ★'
            : '—';

        const n = e => T.filter(t => t.estado === e).length;

        const tech = u.techId && D().get('techs', u.techId);

        const K = {
            solicitante: [
                ['Mis tickets', T.length, 'inbox', 'all'],
                ['Abiertos', open.length, 'folder2-open', 'open'],
                ['Resueltos', n('Resuelto'), 'check2-circle', 'done'],
                ['Cerrados', n('Cerrado'), 'archive', null],
                ['ANS en riesgo', near, 'hourglass-split', 'near', 'warning'],
                ['ANS vencidos', late, 'exclamation-octagon', 'late', 'danger']
            ],

            encargado: [
                ['Asignados', open.length, 'tools', 'open'],
                ['En atención', n('En atención'), 'play-circle', 'work'],
                ['En espera', n('En espera'), 'pause-circle', 'wait'],
                ['Capacidad', `${open.length}/${tech ? tech.cap : 0}`, 'speedometer', null],
                ['ANS en riesgo', near, 'hourglass-split', 'near', 'warning'],
                ['ANS vencidos', late, 'exclamation-octagon', 'late', 'danger']
            ],

            coordinador: [
                ['Tickets totales', T.length, 'inbox', 'all'],
                ['Sin asignar', T.filter(t => t.enCola).length, 'person-dash', 'queue', 'warning'],
                ['Críticos abiertos', open.filter(KF.crit).length, 'lightning-charge', 'crit', 'danger'],
                ['Reasignaciones pend.', D().all('reassign').filter(r => r.estado === 'Pendiente').length, 'arrow-left-right', null],
                ['ANS en riesgo', near, 'hourglass-split', 'near', 'warning'],
                ['ANS vencidos', late, 'exclamation-octagon', 'late', 'danger']
            ],

            supervisor: [
                ['Cumplimiento ANS', cp, 'patch-check', null],
                ['ANS cumplidos', met, 'check2-all', 'done'],
                ['ANS incumplidos', done.length - met, 'x-octagon', null, 'danger'],
                ['Próximos a vencer', near, 'hourglass-split', 'near', 'warning'],
                ['Vencidos abiertos', late, 'exclamation-octagon', 'late', 'danger'],
                ['Satisfacción', avg, 'emoji-smile', null]
            ],

            admin: [
                ['Tickets totales', T.length, 'inbox', 'all'],
                ['Abiertos', open.length, 'folder2-open', 'open'],
                ['Sin asignar', T.filter(t => t.enCola).length, 'person-dash', 'queue', 'warning'],
                ['Cumplimiento ANS', cp, 'patch-check', null],
                ['ANS vencidos', late, 'exclamation-octagon', 'late', 'danger'],
                ['Satisfacción', avg, 'emoji-smile', null]
            ]
        }[u.role] || [];

        const kpi = ([l, v, ic, k, tone]) => {
            const sub = k ? T.filter(KF[k]) : null;
            const wk = sub
                ? sub.filter(t =>
                    new Date(t.fechaCreacion) > Date.now() - 6048e5
                ).length
                : 0;

            const tag = k ? 'a' : 'div';

            return `
                <${tag} class="kpi ${tone || ''}"
                    ${k ? `data-go="tickets" data-k="${k}"
                    role="button" title="Ver: ${l}"` : ''}>

                    <div class="ki">
                        <i class="bi bi-${ic}"></i>
                    </div>

                    <span class="kl">${l}</span>

                    <b class="kv"
                        ${Number.isInteger(v) ? `data-n="${v}"` : ''}>
                        ${v}
                    </b>

                    <div class="kf">
                        <small>${sub ? `+${wk} en 7 días` : 'Indicador'}</small>
                        ${sub ? spark(sub) : ''}
                    </div>
                </${tag}>
            `;
        };

        const stT = x => {
            const h = new Date().getHours();
            const c = S.active(x.id);

          if (!x.shift || x.shift.length < 2) {
    return x.status || 'Disponible';
}

return h < x.shift[0] || h >= x.shift[1]
    ? 'Fuera de turno'
    : c >= (x.cap ?? Infinity)
        ? 'Ocupado'
        : x.status;
        };

        const mkc = (ic, tag, rg, title, sub, extra, btn) => `
            <div class="gcard">
                <div class="gh">
                    <span class="gi"><i class="bi bi-${ic}"></i></span>
                    <span class="gdate">${tag}</span>
                </div>
                ${rg}
                <h6 class="gt">${title}</h6>
                <div class="gs">${sub}</div>
                ${extra}
                ${btn}
            </div>
        `;

        const go_ = (label, attrs, ic) => `
            <button class="btn btn-outline-light btn-sm w-100 justify-content-center"
                ${attrs}>
                <i class="bi bi-${ic}"></i> ${label}
            </button>
        `;

        const urgent = open
            .map(t => [t, A_(t)])
            .sort((a, b) => b[1].pct - a[1].pct)
            .slice(0, 4)
            .map(([t, a]) =>
                mkc(
                    'ticket-detailed',
                    t.prioridad,
                    ring(a),
                    t.codigo,
                    esc(t.titulo),
                    '',
                    go_(
                        'Ver ticket',
                        `data-go="detail" data-arg="${t.id}"`,
                        'eye'
                    )
                )
            ).join('');

        const add = P.has('ticket.create', u) ? `
            <a class="gcard gadd" data-go="create">
                <i class="bi bi-plus-lg"></i>
                <b>Nuevo ticket</b>
                <small>Incidente, solicitud o problema</small>
            </a>
        ` : '';

        const techs = (
            P.has('team.view', u)
                ? D().all('techs')
                : u.techId
                    ? [D().get('techs', u.techId)].filter(Boolean)
                    : []
        ).map(x => {
            const c = S.active(x.id);
            const p = x.cap ? Math.round(c / x.cap * 100) : 0;
            const status = stT(x);
            const user = D().get('users', x.userId);
            const nm = esc(user ? user.name : 'Encargado');

            const can = u.role === 'encargado'
                ? u.techId === x.id && P.has('team.status.own', u)
                : P.has('team.status', u);

            const hasShift = Array.isArray(x.shift) && x.shift.length >= 2;

return mkc(
    'person-gear',
    hasShift ? `${x.shift[0]}:00–${x.shift[1]}:00` : 'Sin turno',
    ring({
        pct: p,
        level: p >= 100 ? 'danger' : p >= 80 ? 'warning' : 'success',
        label: 'capacidad'
    }),
    nm,
    `${c} / ${x.cap ?? '—'} tickets · ${esc(x.spec || 'Sin especialidad')}`,
                nm,
                `${c} / ${x.cap} tickets · ${esc(x.spec)}`,
                `
                    <div class="gf">
                        <span class="badge text-bg-${
                            {
                                Disponible: 'success',
                                Ocupado: 'warning',
                                'Fuera de turno': 'secondary',
                                'No disponible': 'danger'
                            }[status] || 'secondary'
                        }">${status}</span>

                        <label class="tgl" title="Disponibilidad">
                            <input type="checkbox"
                                data-tech="${x.id}"
                                ${x.status === 'Disponible' ? 'checked' : ''}
                                ${can ? '' : 'disabled'}>
                            <i></i>
                        </label>
                    </div>
                `,
                go_(
                    'Ver tickets',
                    `data-go="tickets" data-q="${nm}"`,
                    'list-ul'
                )
            );
        }).join('');

        const TN = {
            Incidente: 'Incidentes',
            Solicitud: 'Solicitudes',
            Problema: 'Problemas'
        };

        const TI = {
            Incidente: 'exclamation-triangle',
            Solicitud: 'journal-check',
            Problema: 'bug'
        };

        const types = (
            P.has('ans.view', u)
                ? Object.keys(ITSM.cfg.prefix)
                : []
        ).map(tp => {
            const d = T.filter(t =>
                t.tipo === tp && t.fechaResolucion
            );

            const m = d.filter(t => A_(t).pct < 100).length;
            const p = d.length ? Math.round(m / d.length * 100) : 0;

            return mkc(
                TI[tp],
                ITSM.cfg.prefix[tp],
                ring({
                    pct: p,
                    level: !d.length
                        ? 'info'
                        : p >= 90
                            ? 'success'
                            : p >= 70
                                ? 'warning'
                                : 'danger',
                    label: d.length ? 'cumplimiento' : 'sin datos'
                }),
                TN[tp],
                `${m} de ${d.length} cumplidos`,
                '',
                go_(
                    'Ver tickets',
                    `data-go="tickets" data-q="${ITSM.cfg.prefix[tp]}-"`,
                    'list-ul'
                )
            );
        }).join('');

        const sec = (ic, t, b) => b ? `
            <h6 class="mt-2">
                <i class="bi bi-${ic}"></i> ${t}
            </h6>
            <div class="grow">${b}</div>
        ` : '';

        const cards =
            sec('stopwatch', 'Más cerca de su ANS', urgent + add) +
            sec('people', 'Equipo', techs) +
            sec('patch-check', 'Cumplimiento por tipo', types);

        const h = new Date().getHours();

        const hi = h < 12
            ? 'Buenos días'
            : h < 19
                ? 'Buenas tardes'
                : 'Buenas noches';

        const act = T.flatMap(t =>
            (t.historial || []).map(x => ({
                ...x,
                c: t.codigo
            }))
        ).sort((a, b) =>
            new Date(b.fecha) - new Date(a.fecha)
        ).slice(0, 6);

        $('#view').innerHTML = `
            <section class="hero">
                <div class="hero-in">
                    <span class="pill">
                        <i class="bi bi-circle-fill"></i>
                        ${late
                            ? `${late} ANS vencido${late > 1 ? 's' : ''} requiere${late > 1 ? 'n' : ''} atención`
                            : 'Operación estable'}
                    </span>

                    <h2>${hi}, <em>${esc(
                        String(u.name || '').split(' ')[0]
                    )}</em></h2>

                    <p>Este es el estado operativo de su mesa de servicios.</p>
                </div>

                <div class="orb o1"></div>
                <div class="orb o2"></div>
            </section>

            <div class="row g-3 mb-3">
                ${K.map(k => `
                    <div class="col-6 col-xl-2">${kpi(k)}</div>
                `).join('')}
            </div>

            ${cards}

            <div class="row g-3">
                ${[
                    ['c1', 'Por estado', 'pie-chart'],
                    ['c2', 'Por tipo', 'bar-chart'],
                    ['c3', 'Por prioridad', 'flag']
                ].map(([id, l, ic]) => `
                    <div class="col-lg-4">
                        <div class="card card-body">
                            <h6><i class="bi bi-${ic}"></i> ${l}</h6>
                            <div style="height:220px">
                                <canvas id="${id}"></canvas>
                            </div>
                        </div>
                    </div>
                `).join('')}
            </div>

            <div class="row g-3 mt-0">
                <div class="col-12">
                    <div class="card card-body">
                        <h6>
                            <i class="bi bi-activity"></i>
                            Actividad reciente
                        </h6>

                        ${act.map(x => `
                            <div class="act">
                                <span class="dot"></span>
                                <div>
                                    <b>${esc(x.c)}</b> · ${esc(x.accion)}
                                    <small>
                                        ${esc(x.detalle)} · ${fmt(x.fecha)}
                                    </small>
                                </div>
                            </div>
                        `).join('') || empty(
                            'activity',
                            'Sin actividad todavía',
                            'Las acciones sobre los tickets aparecerán aquí.'
                        )}
                    </div>
                </div>
            </div>
        `;

        drawCharts(T);
    }

    /* -------------------------------------------------
       TICKETS
    ------------------------------------------------- */

    const filtered = () => S.visible(U())
        .filter(t =>
            (!st.f || t.estado === st.f) &&
            (!st.k || KF[st.k](t)) &&
            (
                (t.codigo || '') +
                (t.titulo || '') +
                (t.solicitanteNombre || '') +
                (t.encargadoNombre || '')
            ).toLowerCase().includes(st.q.toLowerCase())
        )
        .sort((a, b) =>
            new Date(b.fechaCreacion) - new Date(a.fechaCreacion)
        );

    const rows = T => T.map(t => `
        <tr data-go="detail" data-arg="${t.id}">
            <td>
                <div class="tcode">${esc(t.codigo)}</div>
                <div class="ttl">${esc(t.titulo)}</div>
            </td>
            <td>${esc(t.tipo)}</td>
            <td>${esc(t.categoria)}</td>
            <td>${badge(PR[t.prioridad] || 'secondary', t.prioridad)}</td>
            <td>${esc(t.solicitanteNombre)}</td>
            <td>${esc(t.encargadoNombre || (t.enCola ? 'En cola' : '—'))}</td>
            <td>${badge(BS[t.estado] || 'secondary', t.estado)}</td>
            <td style="min-width:150px">${bar(ANS.info(t))}</td>
            <td class="small">${fmt(t.fechaCreacion)}</td>
            <td><i class="bi bi-eye"></i></td>
        </tr>
    `).join('') || `
        <tr>
            <td colspan="10">
                ${empty(
                    'inbox',
                    'No hay tickets para mostrar',
                    P.has('ticket.create')
                        ? 'Cree su primer ticket para comenzar.'
                        : 'Cuando existan tickets aparecerán aquí.',
                    P.has('ticket.create')
                        ? '<button class="btn btn-primary btn-sm" data-go="create">Crear ticket</button>'
                        : ''
                )}
            </td>
        </tr>
    `;

    function tickets() {
        $('#view').innerHTML = `
            <h4 class="mb-3">
                ${U().role === 'solicitante'
                    ? 'Mis tickets'
                    : U().role === 'encargado'
                        ? 'Tickets asignados'
                        : 'Tickets'}
            </h4>

            ${st.k ? `
                <div class="mb-3">
                    <a class="chip" data-go="tickets">
                        <i class="bi bi-funnel"></i>
                        ${KN[st.k]}
                        <i class="bi bi-x-lg"></i>
                    </a>
                </div>
            ` : ''}

            <div class="row g-2 mb-3">
                <div class="col">
                    <input id="q" class="form-control"
                        placeholder="Buscar por código, título o solicitante"
                        value="${esc(st.q)}">
                </div>

                <div class="col-3">
                    <select id="f" class="form-select">
                        <option value="">Todos los estados</option>
                        ${STATES.map(s => `
                            <option ${s === st.f ? 'selected' : ''}>
                                ${s}
                            </option>
                        `).join('')}
                    </select>
                </div>
            </div>

            <div class="card">
                <div class="table-responsive">
                    <table class="table table-hover align-middle mb-0">
                        <thead>
                            <tr>
                                <th>Ticket</th>
                                <th>Tipo</th>
                                <th>Categoría</th>
                                <th>Prioridad</th>
                                <th>Solicitante</th>
                                <th>Encargado</th>
                                <th>Estado</th>
                                <th>ANS</th>
                                <th>Fecha</th>
                                <th>Acciones</th>
                            </tr>
                        </thead>

                        <tbody id="tb">${rows(filtered())}</tbody>
                    </table>
                </div>
            </div>
        `;
    }

    /* -------------------------------------------------
       CREAR TICKET
    ------------------------------------------------- */

    let draftFiles = [];

    function clearDraft() {
        draftFiles.forEach(item => {
            if (item.url) URL.revokeObjectURL(item.url);
        });

        draftFiles = [];
    }

    function fileSize(n) {
        if (n < 1024) return `${n} B`;

        const kb = n / 1024;

        if (kb < 1024) return `${kb.toFixed(1)} KB`;

        return `${(kb / 1024).toFixed(1)} MB`;
    }

    function paintPreviews() {
        const box = $('#previews');

        if (!box) return;

        box.innerHTML = draftFiles.map((item, i) => `
            <div class="pv">
                ${item.url
                    ? `<img src="${item.url}" alt="">`
                    : `<div class="ph"><i class="bi bi-file-earmark"></i></div>`}

                <button type="button" class="x"
                    data-rm-file="${i}"
                    aria-label="Quitar ${esc(item.file.name)}">
                    <i class="bi bi-x-lg"></i>
                </button>

                <div class="meta">
                    <b>${esc(item.file.name)}</b>
                    ${esc(fileSize(item.file.size))}
                </div>
            </div>
        `).join('');
    }

    function addDraft(list) {
        const errors = [];
        const allow = /\.(jpe?g|png|pdf|txt)$/i;

        for (const file of list) {
            if (draftFiles.length >= 5) {
                errors.push('Puede adjuntar hasta 5 archivos.');
                break;
            }

            if (!allow.test(file.name || '')) {
                errors.push(
                    `"${file.name}" no es jpg, png, pdf ni txt.`
                );
                continue;
            }

            if (file.size > 8 * 1024 * 1024) {
                errors.push(`"${file.name}" supera 8 MB.`);
                continue;
            }

            const same = draftFiles.some(item =>
                item.file.name === file.name &&
                item.file.size === file.size &&
                item.file.lastModified === file.lastModified
            );

            if (same) continue;

            draftFiles.push({
                file,
                url: /^image\//.test(file.type || '')
                    ? URL.createObjectURL(file)
                    : ''
            });
        }

        paintPreviews();

        if (errors.length) toast(errors[0], false);
    }

    function sedeOf(user) {
        if (!user) return '';

        return user.sede ||
            user.ubicacion ||
            user.sedeNombre ||
            user.campus ||
            user.location ||
            '';
    }

    function setHint(name, message) {
        const hint = document.querySelector(
            `#fc [data-for="${name}"]`
        );

        if (!hint) return;

        if (!hint.dataset.base) {
            hint.dataset.base = hint.textContent;
        }

        if (message) {
            hint.textContent = message;
            hint.classList.add('err');
            hint.classList.remove('linked');
            return;
        }

        hint.textContent = hint.dataset.linked === '1'
            ? 'Vinculado al perfil del solicitante'
            : hint.dataset.base;

        hint.classList.remove('err');
        hint.classList.toggle('linked', hint.dataset.linked === '1');
    }

    function markField(form, name, message) {
        const el = form.elements[name];

        if (!el) return;

        const bad = !!message;

        el.classList.toggle('is-invalid', bad);
        el.setAttribute('aria-invalid', bad ? 'true' : 'false');

        const wrap = el.closest('.sel');

        if (wrap) wrap.classList.toggle('is-invalid', bad);

        setHint(name, message || '');
    }

    function linkField(input, linked) {
        const hint = input.parentElement
            && input.parentElement.querySelector('.hint');

        if (!hint) return;

        hint.dataset.linked = linked ? '1' : '0';
        setHint(input.name, '');
    }

    function applyRequester(id) {
        const form = $('#fc');

        if (!form) return;

        const user = id ? D().get('users', id) : null;
        const mail = form.elements.correo;
        const loc = form.elements.ubicacion;

        if (!user || !mail || !loc) return;

        const email = user.email || user.correo || '';
        const sede = sedeOf(user);
        const locHint = loc.parentElement
            && loc.parentElement.querySelector('.hint');
        const sedeVinculada = locHint && locHint.dataset.linked === '1';

        mail.value = email;
        linkField(mail, !!email);

        if (sede) {
            loc.value = sede;
            linkField(loc, true);
        } else if (sedeVinculada) {
            loc.value = '';
            linkField(loc, false);
        }
    }

    function paintPriority() {
        const sel = document.querySelector('#fc [name="prioridad"]');
        const wrap = sel && sel.closest('.sel');

        if (wrap) wrap.dataset.prio = sel.value || '';
    }

    function selectField(name, icon, options) {
        return `
            <div class="sel">
                <i class="bi bi-${icon}"></i>
                <select name="${name}" class="form-select"
                    aria-required="true">
                    <option value="">Seleccione…</option>
                    ${opt(options)}
                </select>
                <i class="bi bi-chevron-down chev"></i>
            </div>
        `;
    }

    function create() {
        const u = U();
        const sol = u.role === 'solicitante';
        const people = S.users('solicitante');

        $('#view').innerHTML = `
            <div class="create-lead">
                <div>
                    <h4>Crear ticket</h4>
                    <p>Los campos con <span class="req">*</span> son obligatorios.</p>
                </div>
            </div>

            <form id="fc" class="card ticket-card" novalidate>
                <div class="ticket-grid">
                    <div class="full">
                        <label class="form-label">
                            Título<span class="req">*</span>
                        </label>
                        <input name="titulo" class="form-control"
                            maxlength="80" required
                            aria-required="true"
                            placeholder="Resumen breve del caso">
                        <small class="hint" data-for="titulo">
                            Mínimo 5 caracteres.
                        </small>
                    </div>

                    <div class="full">
                        <label class="form-label">
                            Descripción detallada<span class="req">*</span>
                        </label>
                        <textarea name="descripcion" rows="4"
                            class="form-control" maxlength="1000"
                            required aria-required="true"
                            placeholder="Qué ocurre, desde cuándo y a quién afecta"></textarea>
                        <small class="hint" data-for="descripcion">
                            Mínimo 20 caracteres.
                        </small>
                    </div>

                    <div>
                        <label class="form-label">
                            Tipo<span class="req">*</span>
                        </label>
                        ${selectField(
                            'tipo',
                            'diagram-3',
                            Object.keys(ITSM.cfg.prefix)
                        )}
                        <small class="hint" data-for="tipo">
                            Incidente, solicitud o problema.
                        </small>
                    </div>

                    <div>
                        <label class="form-label">
                            Categoría<span class="req">*</span>
                        </label>
                        ${selectField(
                            'categoria',
                            'folder2',
                            ITSM.cfg.cats
                        )}
                        <small class="hint" data-for="categoria">
                            Área del caso.
                        </small>
                    </div>

                    <div>
                        <label class="form-label">
                            Prioridad<span class="req">*</span>
                        </label>
                        ${selectField('prioridad', 'exclamation-triangle', P4)}
                        <small class="hint" data-for="prioridad">
                            Define el ANS de respuesta y resolución.
                        </small>
                    </div>

                    <div>
                        <label class="form-label">
                            Solicitante<span class="req">*</span>
                        </label>

                        ${sol ? `
                            <input class="form-control"
                                value="${esc(u.name)}" disabled>
                            <input type="hidden" name="solicitanteId"
                                value="${esc(u.id)}">
                        ` : `
                            <div class="sel">
                                <i class="bi bi-person"></i>
                                <select name="solicitanteId"
                                    class="form-select" aria-required="true">
                                    <option value="">Seleccione…</option>
                                    ${people.map(x => `
                                        <option value="${esc(x.id)}">
                                            ${esc(x.name)}
                                        </option>
                                    `).join('')}
                                </select>
                                <i class="bi bi-chevron-down chev"></i>
                            </div>
                        `}

                        <small class="hint" data-for="solicitanteId">
                            ${sol
                                ? 'Su perfil de solicitante.'
                                : 'Al elegirlo se completan correo y sede.'}
                        </small>
                    </div>

                    <div>
                        <label class="form-label">
                            Correo<span class="req">*</span>
                        </label>
                        <input name="correo" class="form-control"
                            type="email" required aria-required="true"
                            value="${sol ? esc(u.email || '') : ''}"
                            placeholder="correo@organizacion.com"
                            autocomplete="email">
                        <small class="hint" data-for="correo">
                            Se usa para las notificaciones del caso.
                        </small>
                    </div>

                    <div>
                        <label class="form-label">
                            Sede / ubicación<span class="req">*</span>
                        </label>
                        <input name="ubicacion" class="form-control"
                            maxlength="60" required aria-required="true"
                            placeholder="Sede, piso o lugar">
                        <small class="hint" data-for="ubicacion">
                            Dónde debe atenderse el caso.
                        </small>
                    </div>

                    <div class="full">
                        <label class="form-label">Evidencia</label>
                        <div id="drop" class="drop" tabindex="0"
                            role="button"
                            aria-label="Adjuntar archivos">
                            <i class="bi bi-cloud-arrow-up"></i>
                            <p>Arrastre archivos aquí o haga clic para elegirlos</p>
                            <small>JPG, PNG, PDF o TXT · hasta 5 archivos · 8 MB cada uno</small>
                        </div>
                        <input id="filepick" type="file" multiple hidden
                            accept=".jpg,.jpeg,.png,.pdf,.txt,image/jpeg,image/png,application/pdf,text/plain">
                        <div id="previews" class="previews"></div>
                    </div>

                    <div id="err" class="full"></div>
                </div>

                <div class="form-bar">
                    <span class="text-secondary small">
                        Puede crear el ticket sin adjuntos.
                    </span>

                    <div class="acts">
                        <button type="button"
                            class="btn btn-outline-light"
                            data-act="abort-create">
                            <i class="bi bi-x-lg"></i>
                            Cancelar
                        </button>

                        <button type="submit" id="fc-submit"
                            class="btn btn-primary">
                            <i class="bi bi-plus-lg"></i>
                            Crear ticket
                        </button>
                    </div>
                </div>
            </form>
        `;

        paintPreviews();
        paintPriority();

        if (sol) applyRequester(u.id);
    }

    /* -------------------------------------------------
       DETALLE DEL TICKET
    ------------------------------------------------- */

    function detail() {
        const u = U();
        const t = D().get('tickets', st.arg);

        if (!t || !S.canSee(u, t)) {
            $('#view').innerHTML = `
                <div class="alert alert-danger">
                    Acceso denegado o ticket inexistente.
                </div>
            `;
            return;
        }

        const a = ANS.info(t);

        const can = p => P.has(p, u) && S.mine(u, t);

        const closed = ['Cerrado', 'Cancelado'].includes(t.estado);

        const pend = D().all('reassign').find(
            r => r.ticketId === t.id && r.estado === 'Pendiente'
        );

        const b = (k, l, c) => `
            <button class="btn btn-${c || 'primary'} btn-sm"
                data-act="${k}" title="${l}">
                <i class="bi bi-${ICO[k] || 'check2'}"></i> ${l}
            </button>
        `;

        const btns = [
            ['Asignado', 'En espera'].includes(t.estado) &&
                can('ticket.status') &&
                b('attend', 'Iniciar / reanudar atención'),

            t.estado === 'En atención' &&
                can('ticket.status') &&
                b('wait', 'Poner en espera', 'warning'),

            t.estado === 'En atención' &&
                can('ticket.resolve') &&
                b('resolve', 'Resolver', 'success'),

            t.estado === 'Resuelto' &&
                can('ticket.close') &&
                b('close', 'Cerrar ticket', 'success'),

            !closed &&
                t.estado !== 'Resuelto' &&
                can('ticket.cancel') &&
                b('cancel', 'Cancelar', 'outline-danger'),

            !closed &&
                t.encargadoId &&
                !pend &&
                u.role === 'encargado' &&
                can('reassign.request') &&
                b('reqre', 'Solicitar reasignación', 'outline-light')
        ].filter(Boolean).join(' ');

        const pv = t.ansPrev?.at(-1);

        $('#view').innerHTML = `
            <div class="d-flex justify-content-between mb-3">
                <div>
                    <h4 class="mb-1">
                        ${esc(t.codigo)} · ${esc(t.titulo)}
                    </h4>

                    ${badge(BS[t.estado] || 'secondary', t.estado)}
                    ${badge(PR[t.prioridad] || 'secondary', t.prioridad)}

                    <span class="text-secondary small ms-1">
                        ${esc(t.tipo)} · ${esc(t.categoria)}
                    </span>
                </div>

                <button class="btn btn-sm btn-outline-light align-self-start"
                    data-go="tickets">
                    Volver a tickets
                </button>
            </div>

            <div class="row g-3">
                <div class="col-lg-8">
                    <div class="card card-body mb-3">
                        <p>${esc(t.descripcion)}</p>

                        <div class="row small text-secondary">
                            <div class="col-md-4">
                                Solicitante:
                                <b class="text-light">
                                    ${esc(t.solicitanteNombre)}
                                </b>
                                <br>${esc(t.correoSolicitante)}
                            </div>

                            <div class="col-md-4">
                                Responsable:
                                <b class="text-light">
                                    ${esc(t.encargadoNombre ||
                                        (t.enCola
                                            ? 'En cola de pendientes'
                                            : 'Sin asignar'))}
                                </b>
                                <br>
                                Ubicación: ${esc(t.ubicacion)}
                            </div>

                            <div class="col-md-4">
                                Creado: ${fmt(t.fechaCreacion)}
                                <br>
                                Resuelto: ${fmt(t.fechaResolucion)}
                                <br>
                                Cerrado: ${fmt(t.fechaCierre)}
                            </div>
                        </div>

                        ${t.solucion ? `
                            <hr>
                            <b>Solución:</b> ${esc(t.solucion)}
                        ` : ''}

                        ${t.calificacion ? `
                            <hr>
                            Calificación:
                            ${'★'.repeat(t.calificacion.estrellas)}
                            ${esc(t.calificacion.comentario)}
                        ` : ''}
                    </div>

                    <div class="card card-body mb-3">
                        <h6>Comentarios</h6>

                        ${(t.comentarios || []).map(c => `
                            <div class="mb-2">
                                <b>${esc(c.usuario)}</b>
                                <small class="text-secondary">
                                    ${esc(c.rol)} · ${fmt(c.fecha)}
                                </small>
                                <div>${esc(c.contenido)}</div>
                            </div>
                        `).join('') ||
                            '<small class="text-secondary">Sin comentarios todavía.</small>'}

                        ${P.has('ticket.comment', u) && !closed ? `
                            <textarea id="cm" class="form-control mt-2"
                                rows="2"></textarea>

                            <div class="mt-2">
                                ${b('comment', 'Agregar comentario')}
                            </div>
                        ` : ''}
                    </div>

                    <div class="card card-body">
                        <h6>Historial y línea de tiempo</h6>

                        ${(t.historial || []).slice().reverse().map(h => `
                            <div class="hist">
                                <b>${esc(h.accion)}</b>
                                <small class="text-secondary">
                                    ${esc(h.usuario)} (${esc(h.rol)}) ·
                                    ${fmt(h.fecha)}
                                </small>
                                <div class="small">${esc(h.detalle)}</div>
                            </div>
                        `).join('')}
                    </div>
                </div>

                <div class="col-lg-4">
                    <div class="card card-body mb-3">
                        <h6><i class="bi bi-stopwatch"></i> ANS</h6>

                        ${ring(a)}

                        <div class="small text-secondary mt-2">
                            Respuesta: ${t.ans.respMin} min
                            · Resolución: ${t.ans.resMin / 60} h laborales
                            <br>
                            Transcurrido:
                            ${Math.round((t.ans.resMin - a.restMin) / 6) / 10} h
                            <br>
                            Restante:
                            ${Math.max(0, Math.round(a.restMin / 6) / 10)} h

                            ${t.pausas?.length
                                ? `<br>Pausas: ${t.pausas.length}`
                                : ''}

                            ${pv
                                ? `<br>ANS anterior: ${pv.resMin / 60} h (${pv.prioridad})`
                                : ''}
                        </div>
                    </div>

                    <div class="card card-body mb-3">
                        <h6>Acciones</h6>

                        <div class="d-flex flex-wrap gap-2">
                            ${btns ||
                                '<small class="text-secondary">Sin acciones disponibles para su rol.</small>'}
                        </div>

                        ${pend ? `
                            <div class="alert alert-warning mt-3 mb-0 small">
                                Reasignación solicitada por
                                ${esc(pend.por)}:
                                ${esc(pend.motivo)}
                            </div>
                        ` : ''}

                        ${P.has('ticket.priority', u) && !closed ? `
                            <div class="input-group input-group-sm mt-3">
                                <select id="np" class="form-select">
                                    ${P4.map(p => `
                                        <option ${p === t.prioridad ? 'selected' : ''}>
                                            ${p}
                                        </option>
                                    `).join('')}
                                </select>

                                <button class="btn btn-outline-light"
                                    data-act="prio">
                                    Cambiar prioridad
                                </button>
                            </div>
                        ` : ''}

                        ${P.has('ticket.reassign', u) && !closed ? `
                            <div class="mt-3">
                                <select id="nt"
                                    class="form-select form-select-sm mb-2">
                                    ${D().all('techs').map(x => {
                                        const user = D().get('users', x.userId);

                                        return `
                                            <option value="${x.id}">
                                                ${esc(user?.name || 'Encargado')}
                                                (${S.active(x.id)}/${x.cap} ·
                                                ${esc(x.status)})
                                            </option>
                                        `;
                                    }).join('')}
                                </select>

                                <input id="rm"
                                    class="form-control form-control-sm mb-2"
                                    placeholder="Motivo">

                                <button class="btn btn-sm btn-outline-light"
                                    data-act="reassign">
                                    Asignar / reasignar
                                </button>
                            </div>
                        ` : ''}
                    </div>

                    <div class="card card-body mb-3">
                        <h6>Evidencias</h6>

                        ${(t.evidencias || []).map(e => `
                            <div class="small">
                                <i class="bi bi-paperclip"></i>
                                ${esc(e.nombreArchivo)} ·
                                ${esc(e.extension)} ·
                                ${esc(e.tamano)}
                                ${e.url ? `
                                    · <a href="${esc(e.url)}"
                                        target="_blank" rel="noopener">
                                        Abrir
                                    </a>
                                ` : ''}
                            </div>
                        `).join('') ||
                            '<small class="text-secondary">Sin evidencias.</small>'}

                        ${can('ticket.evidence') && !closed ? `
                            <div class="mt-2">
                                ${b('evid', 'Adjuntar (simulado)', 'outline-light')}
                            </div>
                        ` : ''}
                    </div>

                    ${u.role === 'solicitante' &&
                        t.estado === 'Cerrado' &&
                        !t.calificacion ? `
                        <div class="card card-body">
                            <h6>Califique el servicio</h6>

                            <select id="rs"
                                class="form-select form-select-sm mb-2">
                                ${[5, 4, 3, 2, 1].map(n => `
                                    <option value="${n}">
                                        ${'★'.repeat(n)}
                                    </option>
                                `).join('')}
                            </select>

                            <input id="rc"
                                class="form-control form-control-sm mb-2"
                                placeholder="Comentario (opcional)">

                            ${b('rate', 'Enviar calificación')}
                        </div>
                    ` : ''}
                </div>
            </div>
        `;
    }

    /* -------------------------------------------------
       NOTIFICACIONES
    ------------------------------------------------- */

    function notifs() {
        const N = D().all('notifs')
            .filter(n =>
                n.userId === U().id &&
                (!st.unread || !n.leida)
            )
            .sort((a, b) =>
                new Date(b.fecha) - new Date(a.fecha)
            );

        $('#view').innerHTML = `
            <div class="d-flex justify-content-between mb-3">
                <h4>Notificaciones</h4>

                <div class="d-flex gap-3 align-items-center">
                    <label class="d-flex align-items-center gap-2 small text-secondary">
                        Solo no leídas
                        <span class="tgl">
                            <input type="checkbox" id="unr"
                                ${st.unread ? 'checked' : ''}>
                            <i></i>
                        </span>
                    </label>

                    <button class="btn btn-sm btn-outline-light"
                        data-act="readall">
                        Marcar todas como leídas
                    </button>
                </div>
            </div>

            <div class="card">
                ${N.map(n => `
                    <div class="p-3 border-bottom ${n.leida ? 'text-secondary' : ''}"
                        role="button"
                        data-act="read"
                        data-id="${n.id}">

                        <i class="bi bi-${
                            n.leida
                                ? 'envelope-open'
                                : 'bell-fill text-primary'
                        } me-2"></i>

                        <b>${esc(n.accion)}</b> —
                        ${esc(n.msg)}

                        <small class="float-end">${fmt(n.fecha)}</small>
                    </div>
                `).join('') || empty(
                    'bell-slash',
                    'Sin notificaciones',
                    'Le avisaremos cuando haya novedades en sus tickets.'
                )}
            </div>
        `;
    }

    /* -------------------------------------------------
       CORREO SIMULADO
    ------------------------------------------------- */

    function mail() {
        const u = U();

        const M = D().all('mails')
            .filter(m =>
                st.tab === 'in'
                    ? m.to === u.email
                    : m.from === u.email
            )
            .sort((a, b) =>
                new Date(b.fecha) - new Date(a.fecha)
            );

        $('#view').innerHTML = `
            <h4>Correo simulado</h4>

            <div class="mb-3 btn-group">
                ${[
                    ['in', 'Recibidos'],
                    ['out', 'Enviados']
                ].map(([k, l]) => `
                    <button class="btn btn-sm btn-${
                        st.tab === k ? 'primary' : 'outline-light'
                    }"
                        data-act="tab"
                        data-tab="${k}">
                        ${l}
                    </button>
                `).join('')}
            </div>

            <div class="card">
                ${M.map(m => `
                    <details class="p-3 border-bottom">
                        <summary>
                            <b>${esc(m.subject)}</b>

                            <small class="text-secondary ms-2">
                                ${esc(st.tab === 'in' ? m.from : m.to)}
                                · ${fmt(m.fecha)}
                            </small>
                        </summary>

                        <pre class="mt-2 mb-0 text-light"
                            style="white-space:pre-wrap;font-family:inherit">Para: ${esc(m.to)}

${esc(m.body)}</pre>
                    </details>
                `).join('') || empty(
                    'envelope-open',
                    'Bandeja vacía',
                    'Los correos simulados de sus tickets aparecerán aquí.'
                )}
            </div>

            <p class="small text-secondary mt-2">
                Correo simulado: no se envía nada real.
            </p>
        `;
    }

    /* -------------------------------------------------
       CONFIGURACIÓN
    ------------------------------------------------- */

    function config() {
        const d = D().db;

        $('#view').innerHTML = `
            <h4 class="mb-3">Configuración y datos demo</h4>

            <div class="card card-body mb-3">
                <p class="text-secondary">
                    Tickets: ${d.tickets.length}
                    · Notificaciones: ${d.notifs.length}
                    · Correos: ${d.mails.length}.
                </p>

                <div class="d-flex gap-2">
                    <button class="btn btn-primary" data-act="demo">
                        Generar datos demo
                    </button>

                    <button class="btn btn-outline-danger"
                        data-act="reset">
                        Restablecer datos demo
                    </button>
                </div>
            </div>

            <div class="card card-body">
                <h6>
                    ANS configurado (minutos laborales:
                    respuesta / resolución)
                    · Horario ${ITSM.cfg.work.start}:00–${ITSM.cfg.work.end}:00,
                    lunes a viernes
                </h6>

                <table class="table table-sm mb-0">
                    <thead>
                        <tr>
                            <th>Tipo</th>
                            ${P4.map(p => `<th>${p}</th>`).join('')}
                        </tr>
                    </thead>

                    <tbody>
                        ${Object.entries(ITSM.cfg.ans).map(([t, o]) => `
                            <tr>
                                <td>${t}</td>
                                ${P4.map(p => `
                                    <td>${o[p][0]} / ${o[p][1]}</td>
                                `).join('')}
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
        `;
    }

    /* -------------------------------------------------
       EVENTOS DE LA INTERFAZ
    ------------------------------------------------- */

    document.addEventListener('click', e => {
        const rm = e.target.closest('[data-rm-file]');

        if (rm) {
            e.preventDefault();

            const index = +rm.dataset.rmFile;
            const item = draftFiles[index];

            if (item && item.url) URL.revokeObjectURL(item.url);

            draftFiles.splice(index, 1);
            paintPreviews();
            return;
        }

        const drop = e.target.closest('#drop');

        if (drop && !$('#fc')?.dataset.busy) {
            $('#filepick')?.click();
            return;
        }

        const fill = e.target.closest('[data-fill]');

        if (fill) {
            const username = fill.dataset.fill;
            const account = DEMO_LOGIN[username];

            if (account) {
                $('#lu').value = username;
                $('#lp').value = account.pass;
            }

            return;
        }

        const el = e.target.closest('[data-go],[data-act]');

        if (!el) return;

        if (el.dataset.go) {
            st.k = el.dataset.k || '';
            st.q = el.dataset.q || '';

            if (el.dataset.k) st.f = '';

            return go(el.dataset.go, el.dataset.arg);
        }

        if (el.dataset.act === 'logout') {
            run(() => A.logout());
            return;
        }

        if (el.dataset.act === 'abort-create') {
            const form = $('#fc');
            const dirty = draftFiles.length ||
                ['titulo', 'descripcion'].some(name =>
                    (form?.elements[name]?.value || '').trim()
                );

            if (
                dirty &&
                !confirm('Se descartará lo que escribió. ¿Desea salir?')
            ) {
                return;
            }

            go(P.has('ticket.view') ? 'tickets' : 'dashboard');
            return;
        }

        const action = A[el.dataset.act];

        if (typeof action !== 'function') {
            toast('Acción no reconocida.', false);
            return;
        }

        run(() => action(
            D().get('tickets', st.arg),
            el
        ));
    });

    document.addEventListener('input', e => {
        if (e.target.form && e.target.form.id === 'fc') {
            const name = e.target.name;

            if (!name) return;

            e.target.classList.remove('is-invalid');

            const wrap = e.target.closest('.sel');

            if (wrap) wrap.classList.remove('is-invalid');

            if (name === 'correo' || name === 'ubicacion') {
                const hint = e.target.parentElement
                    && e.target.parentElement.querySelector('.hint');

                if (hint) hint.dataset.linked = '0';
            }

            setHint(name, '');
        }

        if (e.target.id === 'q') {
            st.q = e.target.value;

            const tb = $('#tb');

            if (tb) tb.innerHTML = rows(filtered());
        }
    });

    document.addEventListener('change', async e => {
        if (e.target.id === 'filepick') {
            addDraft(e.target.files || []);
            e.target.value = '';
            return;
        }

        if (e.target.form && e.target.form.id === 'fc') {
            if (e.target.name === 'solicitanteId') {
                applyRequester(e.target.value);
                e.target.classList.remove('is-invalid');
                setHint('solicitanteId', '');
            }

            if (e.target.name === 'prioridad') paintPriority();

            if (['tipo', 'categoria', 'prioridad'].includes(e.target.name)) {
                e.target.classList.remove('is-invalid');
                const wrap = e.target.closest('.sel');
                if (wrap) wrap.classList.remove('is-invalid');
                setHint(e.target.name, '');
            }
        }

        if (e.target.dataset.tech) {
            const checkbox = e.target;
            const on = checkbox.checked;

            checkbox.disabled = true;

            try {
                await S.setTechStatus(
                    checkbox.dataset.tech,
                    on ? 'Disponible' : 'No disponible',
                    U()
                );

                toast(
                    on
                        ? 'Encargado disponible para nuevas asignaciones.'
                        : 'Encargado marcado como no disponible.'
                );

                render();
            } catch (error) {
                checkbox.checked = !on;
                checkbox.disabled = false;

                toast(error.message, false);
            }

            return;
        }

        if (e.target.id === 'unr') {
            st.unread = e.target.checked;
            render();
            return;
        }

        if (e.target.id === 'f') {
            st.f = e.target.value;

            const tb = $('#tb');

            if (tb) tb.innerHTML = rows(filtered());
        }
    });

    /* -------------------------------------------------
       FORMULARIOS
    ------------------------------------------------- */

    document.addEventListener('submit', async e => {
        e.preventDefault();

        /* Inicio de sesión Firebase */
        if (e.target.id === 'fl') {
            const username = $('#lu').value.trim();
            const password = $('#lp').value;

            if (!username || !password) {
                toast('Complete usuario y contraseña.', false);
                return;
            }

            const submit = e.target.querySelector(
                'button[type="submit"]'
            );

            if (submit) {
                submit.disabled = true;
                submit.innerHTML = 'Validando...';
            }

            try {
                const account = DEMO_LOGIN[username];

                const email = account
                    ? account.email
                    : username;

                await ITSM.Firebase.auth.signInWithEmailAndPassword(
                    email,
                    password
                );

                /*
                  onAuthStateChanged detectará el inicio de sesión
                  y ejecutará loadUserData().
                */

            } catch (error) {
                console.error('Error de autenticación:', error);

                let message = 'No fue posible iniciar sesión.';

                if (
                    error.code === 'auth/invalid-credential' ||
                    error.code === 'auth/wrong-password' ||
                    error.code === 'auth/user-not-found'
                ) {
                    message = 'Usuario o contraseña incorrectos.';
                } else if (error.code === 'auth/too-many-requests') {
                    message = 'Demasiados intentos. Intente más tarde.';
                } else if (error.code === 'auth/network-request-failed') {
                    message = 'No hay conexión con Firebase.';
                } else if (error.code === 'auth/invalid-email') {
                    message = 'El correo electrónico no es válido.';
                }

                toast(message, false);

                if (submit) {
                    submit.disabled = false;
                    submit.innerHTML = `
                        <i class="bi bi-box-arrow-in-right"></i>
                        Iniciar sesión
                    `;
                }
            }

            return;
        }

        /* Creación de tickets */
        if (e.target.id === 'fc') {
            const form = e.target;
            const f = Object.fromEntries(new FormData(form));
            const er = [];

            const check = (name, message, bad) => {
                markField(form, name, bad ? message : '');

                if (bad) er.push(message);
            };

            check(
                'titulo',
                'El título debe tener al menos 5 caracteres.',
                (f.titulo || '').trim().length < 5
            );

            check(
                'descripcion',
                'La descripción debe tener al menos 20 caracteres.',
                (f.descripcion || '').trim().length < 20
            );

            check('tipo', 'Seleccione un tipo.', !f.tipo);
            check('categoria', 'Seleccione una categoría.', !f.categoria);
            check('prioridad', 'Seleccione una prioridad.', !f.prioridad);

            if (!U() || U().role !== 'solicitante') {
                check(
                    'solicitanteId',
                    'Seleccione el solicitante.',
                    !f.solicitanteId
                );
            }

            check(
                'correo',
                'Ingrese un correo válido.',
                !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(f.correo || '')
            );

            check(
                'ubicacion',
                'Indique la sede o ubicación.',
                !(f.ubicacion || '').trim()
            );

            if (er.length) {
                $('#err').innerHTML = `
                    <div class="alert alert-danger mb-0">
                        ${er.map(esc).join('<br>')}
                    </div>
                `;

                const first = form.querySelector('.is-invalid');

                if (first) first.focus();

                return;
            }

            $('#err').innerHTML = '';

            const submit = $('#fc-submit');
            const cancel = form.querySelector(
                '[data-act="abort-create"]'
            );

            form.dataset.busy = '1';

            if (submit) {
                submit.disabled = true;
                submit.innerHTML = `
                    <i class="bi bi-arrow-repeat spin"></i>
                    Creando ticket...
                `;
            }

            if (cancel) cancel.disabled = true;

            try {
                f.archivos = draftFiles.map(item => item.file);

                const ticket = await S.create(f, U());

                clearDraft();

                st.view = 'detail';
                st.arg = ticket.id;

                await ANS.check();

                render();

                toast(
                    `Ticket ${ticket.codigo} creado` +
                    (
                        ticket.enCola
                            ? ' y enviado a la cola de pendientes.'
                            : ` y asignado a ${ticket.encargadoNombre || 'un encargado'}.`
                    )
                );
            } catch (error) {
                console.error('Error creando ticket:', error);

                toast(
                    error.message || 'No fue posible crear el ticket.',
                    false
                );

                form.dataset.busy = '';

                if (submit) {
                    submit.disabled = false;
                    submit.innerHTML = `
                        <i class="bi bi-plus-lg"></i>
                        Crear ticket
                    `;
                }

                if (cancel) cancel.disabled = false;
            }
        }
    });

    document.addEventListener('dragover', e => {
        if (!e.target.closest || !e.target.closest('#drop')) return;

        e.preventDefault();
        $('#drop').classList.add('over');
    });

    document.addEventListener('dragleave', e => {
        const drop = e.target.closest && e.target.closest('#drop');

        if (drop) drop.classList.remove('over');
    });

    document.addEventListener('drop', e => {
        const drop = e.target.closest && e.target.closest('#drop');

        if (!drop || $('#fc')?.dataset.busy) return;

        e.preventDefault();
        drop.classList.remove('over');
        addDraft(e.dataTransfer.files || []);
    });

    document.addEventListener('keydown', e => {
        if (
            e.target.id === 'drop' &&
            (e.key === 'Enter' || e.key === ' ')
        ) {
            e.preventDefault();
            $('#filepick')?.click();
        }
    });

    document.addEventListener('keydown', e => {
        const g = $('#gs');

        if (
            e.key === '/' &&
            g &&
            !/INPUT|TEXTAREA|SELECT/.test(
                document.activeElement.tagName
            )
        ) {
            e.preventDefault();
            g.focus();
        }

        if (e.key === 'Enter' && e.target.id === 'gs') {
            st.q = e.target.value;
            st.f = '';
            st.k = '';

            go('tickets');
        }
    });

    /* -------------------------------------------------
       INICIALIZACIÓN DE LA INTERFAZ
    ------------------------------------------------- */

    ITSM.UI = {
        start() {
            const auth = ITSM.Firebase?.auth;

            if (!auth) {
                console.error('Firebase Authentication no está disponible.');
                loginView('No se pudo conectar con Firebase.');
                return;
            }

            loginView();

            auth.onAuthStateChanged(async authUser => {
                await loadUserData(authUser);
            });

            /*
              Revisar ANS y actualizar notificaciones periódicamente.
              No se ejecuta hasta que exista una sesión activa.
            */
            setInterval(async () => {
                if (!U()) return;

                try {
                    await ANS.check();
                    bell();
                } catch (error) {
                    console.error('Error revisando ANS:', error);
                }
            }, 30000);
        }
    };

})();

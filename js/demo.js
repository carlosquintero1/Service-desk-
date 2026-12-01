
/* demo.js
   Datos de demostración de ServiceDesk ITSM.
   Los registros se almacenan en Firebase Firestore.
*/

ITSM.Demo = {

    // ----------------------------------------------
    // ESCENARIOS DE DEMOSTRACIÓN
    // ----------------------------------------------

    // [tipo, prioridad, categoría, edad laboral en minutos, estado final]

    spec: [

        ['Incidente', 'Alta', 'Hardware', 900, 'closed'],
        ['Solicitud', 'Media', 'Accesos', 1200, 'closed'],
        ['Incidente', 'Media', 'Redes', 700, 'resolved'],
        ['Problema', 'Baja', 'Software', 2000, 'closed'],

        ['Incidente', 'Crítica', 'Redes', 200, 'working'],
        ['Incidente', 'Alta', 'Hardware', 420, 'working'],
        ['Solicitud', 'Baja', 'Software', 300, 'wait'],
        ['Problema', 'Media', 'Redes', 2500, 'working'],

        ['Incidente', 'Media', 'Redes', 1700, 'working'],
        ['Incidente', 'Baja', 'Otro', 100, 'assigned'],
        ['Incidente', 'Crítica', 'Software', 50, 'assigned'],
        ['Solicitud', 'Media', 'Hardware', 600, 'working'],

        ['Incidente', 'Media', 'Hardware', 5, 'assigned'],
        ['Solicitud', 'Crítica', 'Redes', 10, 'assigned']

    ],

    // ----------------------------------------------
    // GENERAR DATOS DEMO
    // ----------------------------------------------

    async generate() {

        const S = ITSM.Svc;
        const D = ITSM.Data;

        const sys = {
            id: 'sys',
            name: 'Sistema demo',
            role: 'admin',
            email: 'servicedesk@demo.local'
        };

        // Evitar generación duplicada
        const existing = D.all('tickets').filter(t =>
            t.demo === true
        );

        if (existing.length) {
            throw new Error(
                'Ya existen tickets demo. Restablézcalos antes de generar otros.'
            );
        }

        const solicitantes = S.users('solicitante');

        if (!solicitantes.length) {
            throw new Error(
                'No hay usuarios solicitantes registrados en Firebase.'
            );
        }

        if (!S.users('admin').length) {
            throw new Error(
                'No se encontró el perfil de administrador.'
            );
        }

        let generated = 0;

        // Procesar los escenarios uno por uno
        for (let i = 0; i < this.spec.length; i++) {

            const [
                tipo,
                prioridad,
                categoria,
                age,
                finalState
            ] = this.spec[i];

            const solicitante = solicitantes[i % solicitantes.length];

            // Crear ticket
            const ticket = await S.create({

                titulo:
                    `${tipo} demo ${i + 1}: problema de ${categoria.toLowerCase()}`,

                descripcion:
                    'Ticket generado automáticamente para la demostración del sistema.',

                tipo,
                categoria,
                prioridad,

                ubicacion:
                    i % 2 ? 'Sede norte' : 'Sede principal',

                correo: solicitante.email,

                solicitanteId: solicitante.id

            }, sys);

            // Identificarlo como registro de demostración
            ticket.demo = true;

            // Establecer antigüedad laboral
            ticket.fechaCreacion = ITSM.Time.back(age);

            await D.update('tickets', ticket);

            generated++;

            // Si no fue asignado automáticamente,
            // no avanzar en el flujo de estados.
            if (
                ticket.estado !== 'Asignado' ||
                finalState === 'assigned'
            ) {
                continue;
            }

            // Cambiar estado a En atención
            await S.move(
                ticket,
                'En atención',
                sys
            );

            // Estado En espera
            if (finalState === 'wait') {

                await S.move(
                    ticket,
                    'En espera',
                    sys,
                    {
                        motivo: 'Esperando información del solicitante'
                    }
                );

            }

            // Estado Resuelto
            if (
                finalState === 'resolved' ||
                finalState === 'closed'
            ) {

                await S.move(
                    ticket,
                    'Resuelto',
                    sys,
                    {
                        motivo: 'Se aplicó la solución estándar.'
                    }
                );

                ticket.fechaResolucion =
                    ITSM.Time.back(Math.round(age * 0.4));

                await D.update('tickets', ticket);

            }

            // Estado Cerrado
            if (finalState === 'closed') {

                await S.move(
                    ticket,
                    'Cerrado',
                    sys
                );

                ticket.calificacion = {

                    estrellas: 3 + (i % 3),

                    comentario: '',

                    fecha: new Date()

                };

                await D.update('tickets', ticket);

            }

        }

        // Revisar alertas de ANS
        await ITSM.ANS.check();

        return {
            total: generated,
            mensaje: `${generated} tickets demo procesados correctamente`
        };

    },

    // ----------------------------------------------
    // RESTABLECER DATOS DE DEMOSTRACIÓN
    // ----------------------------------------------

    async reset() {

        const D = ITSM.Data;

        // Identificar exclusivamente los tickets demo
        const demoTickets = D.all('tickets').filter(t =>
            t.demo === true
        );

        const ticketIds = demoTickets.map(t => t.id);

        if (!ticketIds.length) {
            return {
                total: 0,
                mensaje: 'No hay tickets demo para eliminar.'
            };
        }

        let deleted = 0;

        // Eliminar notificaciones relacionadas
        const notifications = D.all('notifs').filter(n =>
            ticketIds.includes(n.ticketId)
        );

        for (const notification of notifications) {
            await D.remove('notifs', notification.id);
            deleted++;
        }

        // Eliminar correos simulados relacionados
        const mails = D.all('mails').filter(m =>
            ticketIds.includes(m.ticketId)
        );

        for (const mail of mails) {
            await D.remove('mails', mail.id);
            deleted++;
        }

        // Eliminar solicitudes de reasignación relacionadas
        const requests = D.all('reassign').filter(r =>
            ticketIds.includes(r.ticketId)
        );

        for (const request of requests) {
            await D.remove('reassign', request.id);
            deleted++;
        }

        // Eliminar únicamente los tickets marcados como demo
        for (const ticket of demoTickets) {
            await D.remove('tickets', ticket.id);
            deleted++;
        }

        return {
            total: demoTickets.length,
            registrosEliminados: deleted,
            mensaje: 'Los datos de demostración fueron restablecidos.'
        };

    }

};

console.log('Servicio de demostración preparado');

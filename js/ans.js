
/* ans.js
   Reloj ANS de ServiceDesk ITSM.
   Tiempo laboral, pausas y alertas persistidas en Firestore.
*/

ITSM.Time = {

    // ----------------------------------------------
    // DETERMINAR SI UNA FECHA ESTÁ EN HORARIO LABORAL
    // ----------------------------------------------

    isWork(d) {

        const work = ITSM.cfg.work;
        const hour = d.getHours() + d.getMinutes() / 60;

        return work.days.includes(d.getDay()) &&
            hour >= work.start &&
            hour < work.end;

    },

    // ----------------------------------------------
    // CALCULAR MINUTOS LABORALES
    // ----------------------------------------------

    bm(a, b) {

        let minutes = 0;

        for (
            let time = +new Date(a);
            time < +new Date(b);
            time += 300000
        ) {

            if (this.isWork(new Date(time))) {
                minutes += 5;
            }

        }

        return minutes;

    },

    // ----------------------------------------------
    // CALCULAR UNA FECHA HACIA ATRÁS
    // ----------------------------------------------

    back(min) {

        let time = Date.now();
        let elapsed = 0;

        while (elapsed < min) {

            time -= 300000;

            if (this.isWork(new Date(time))) {
                elapsed += 5;
            }

        }

        return new Date(time);

    }

};

// ==================================================
// SERVICIO DE ACUERDOS DE NIVEL DE SERVICIO
// ==================================================

ITSM.ANS = {

    // ----------------------------------------------
    // INFORMACIÓN DEL ANS DE UN TICKET
    // ----------------------------------------------

    info(t) {

        const T = ITSM.Time;

        const end =
            t.fechaResolucion ||
            t.fechaCancel ||
            new Date();

        let elapsed = T.bm(t.fechaCreacion, end);

        const pauses = t.pausas || [];

        pauses.forEach(pause => {

            elapsed -= T.bm(
                pause.inicio,
                pause.fin || end
            );

        });

        elapsed = Math.max(0, elapsed);

        const limit = t.ans.resMin;

        const percentage = limit > 0
            ? elapsed / limit * 100
            : 100;

        const level =
            percentage >= 100
                ? 'danger'
                : percentage >= 80
                    ? 'warning'
                    : 'success';

        return {

            pct: percentage,

            level,

            label: {
                danger: 'ANS vencido',
                warning: 'Próximo a vencer',
                success: 'Dentro del ANS'
            }[level],

            restMin: limit - elapsed

        };

    },

    // ----------------------------------------------
    // REVISAR Y GENERAR ALERTAS
    // ----------------------------------------------

    async check() {

        const S = ITSM.Svc;
        const tickets = ITSM.Data.all('tickets');

        let generated = 0;

        for (const ticket of tickets) {

            // No revisar tickets finalizados
            if (
                ticket.fechaResolucion ||
                ticket.fechaCancel ||
                ['Cerrado', 'Cancelado'].includes(ticket.estado)
            ) {
                continue;
            }

            if (!ticket.ans || !ticket.fechaCreacion) {
                continue;
            }

            const percentage = this.info(ticket).pct;

            const thresholds = [
                [80, 'a80', 'ANS próximo a vencer'],
                [100, 'a100', 'ANS vencido']
            ];

            for (const [limit, flag, message] of thresholds) {

                if (percentage >= limit && !ticket[flag]) {

                    // Marcar antes de guardar la alerta
                    ticket[flag] = true;

                    const recipients = [
                        S.techUser(ticket),
                        ...S.users('coordinador'),
                        ...S.users('supervisor')
                    ].filter(Boolean);

                    await S.event(
                        ticket,
                        null,
                        message,
                        `${Math.floor(percentage)} % del ANS consumido`,
                        recipients
                    );

                    generated++;

                }

            }

        }

        return generated;

    }

};

console.log('Servicio ANS preparado');

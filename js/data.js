
/* data.js
   Capa de datos de ServiceDesk ITSM.
   Firestore es la base de datos principal.
   Mantiene una copia local para facilitar las consultas de la interfaz.
*/

window.ITSM = window.ITSM || {};
ITSM.user = ITSM.user || null;

// --------------------------------------------------
// CONFIGURACIÓN GENERAL
// --------------------------------------------------

ITSM.cfg = {
    work: {
        start: 8,
        end: 18,
        days: [1, 2, 3, 4, 5]
    },

    prefix: {
        Incidente: 'INC',
        Solicitud: 'SR',
        Problema: 'PRB'
    },

    cats: [
        'Hardware',
        'Redes',
        'Software',
        'Accesos',
        'Otro'
    ],

    ans: {
        Incidente: {
            'Crítica': [30, 240],
            Alta: [60, 480],
            Media: [240, 1440],
            Baja: [480, 2880]
        },

        Solicitud: {
            'Crítica': [60, 480],
            Alta: [240, 1440],
            Media: [480, 2880],
            Baja: [960, 4320]
        },

        Problema: {
            'Crítica': [120, 1440],
            Alta: [240, 2880],
            Media: [480, 4320],
            Baja: [960, 7200]
        }
    }
};

// --------------------------------------------------
// SERVICIO DE DATOS FIRESTORE
// --------------------------------------------------

ITSM.Data = {

    db: {
        n: 0,
        seq: {
            INC: 0,
            SR: 0,
            PRB: 0
        },
        users: [],
        techs: [],
        tickets: [],
        notifs: [],
        mails: [],
        reassign: []
    },

    // Colecciones utilizadas en Firestore
    collections: [
        'users',
        'techs',
        'tickets',
        'notifs',
        'mails',
        'reassign'
    ],

    // --------------------------------------------------
    // CONVERSIÓN DE DATOS
    // --------------------------------------------------

    convert(value) {

        if (value && typeof value.toDate === 'function') {
            return value.toDate();
        }

        if (Array.isArray(value)) {
            return value.map(item => this.convert(item));
        }

        if (value && typeof value === 'object') {

            var result = {};

            Object.keys(value).forEach(key => {
                result[key] = this.convert(value[key]);
            });

            return result;
        }

        return value;
    },

    // --------------------------------------------------
    // CARGAR INFORMACIÓN DESDE FIRESTORE
    // --------------------------------------------------

   async loadAll() {

    var db = ITSM.Firebase.db;

    for (var collection of this.collections) {

        console.log('Cargando colección:', collection);

        try {

            var snapshot = await db
                .collection(collection)
                .get();

            var records = [];

            snapshot.forEach(doc => {

                var data = this.convert(doc.data());

                data.__docId = doc.id;

                if (!data.id) {
                    data.id = doc.id;
                }

                records.push(data);
            });

            this.db[collection] = records;

            console.log(
                'Colección cargada correctamente:',
                collection,
                records.length
            );

        } catch (error) {

            console.error(
                'Error en colección:',
                collection,
                error
            );

            throw error;
        }
    }

    console.log('Datos cargados desde Firestore');

    return this.db;
},

    // --------------------------------------------------
    // CONSULTAS LOCALES
    // --------------------------------------------------

    all(collection) {

        if (!this.db[collection]) {
            return [];
        }

        return this.db[collection];
    },

    get(collection, id) {

        return this.all(collection).find(item =>
            item.id === id ||
            item.uid === id ||
            item.__docId === id
        );
    },

    // --------------------------------------------------
    // OBTENER DOCUMENTO DE FIRESTORE
    // --------------------------------------------------

    getDocId(collection, item) {

        if (item.__docId) {
            return item.__docId;
        }

        if (item.uid) {
            return item.uid;
        }

        return item.id;
    },

    // --------------------------------------------------
    // INSERTAR REGISTRO
    // --------------------------------------------------

    async add(collection, object) {

        var db = ITSM.Firebase.db;

        var data = Object.assign({}, object);

        delete data.__docId;

        var reference;

        if (collection === 'users' && data.uid) {

            reference = db
                .collection(collection)
                .doc(data.uid);

            await reference.set(data);

        } else {

            reference = await db
                .collection(collection)
                .add(data);
        }

        var saved = Object.assign({}, data, {
            id: data.id || reference.id,
            __docId: reference.id
        });

        this.db[collection].push(saved);

        return saved;
    },

    // --------------------------------------------------
    // ACTUALIZAR REGISTRO
    // --------------------------------------------------

    async update(collection, object) {

        var db = ITSM.Firebase.db;

        var docId = this.getDocId(collection, object);

        if (!docId) {
            throw new Error('No se encontró el identificador del registro.');
        }

        var data = Object.assign({}, object);

        delete data.__docId;

        await db
            .collection(collection)
            .doc(docId)
            .set(data, { merge: true });

        var saved = Object.assign({}, object, {
            __docId: docId
        });

        var index = this.db[collection].findIndex(item =>
            item.__docId === docId ||
            item.id === object.id
        );

        if (index >= 0) {
            this.db[collection][index] = saved;
        } else {
            this.db[collection].push(saved);
        }

        return saved;
    },

    // --------------------------------------------------
    // ELIMINAR REGISTRO
    // --------------------------------------------------

    async remove(collection, id) {

        var item = this.get(collection, id);

        if (!item) {
            return false;
        }

        var docId = this.getDocId(collection, item);

        await ITSM.Firebase.db
            .collection(collection)
            .doc(docId)
            .delete();

        this.db[collection] = this.db[collection].filter(record =>
            record.__docId !== docId
        );

        return true;
    },

    // --------------------------------------------------
    // GENERAR CÓDIGOS ÚNICOS
    // --------------------------------------------------

    async code(prefix) {

        var db = ITSM.Firebase.db;
        var reference = db.collection('counters').doc('tickets');

        var number = await db.runTransaction(async transaction => {

            var snapshot = await transaction.get(reference);

            var counters = snapshot.exists
                ? snapshot.data()
                : {};

            var next = (counters[prefix] || 0) + 1;

            transaction.set(reference, {
                [prefix]: next
            }, { merge: true });

            return next;
        });

        return prefix + '-' + String(number).padStart(4, '0');
    },

    // --------------------------------------------------
    // LIMPIAR CACHÉ LOCAL
    // --------------------------------------------------

    clearCache() {

        this.db = {
            n: 0,
            seq: {
                INC: 0,
                SR: 0,
                PRB: 0
            },
            users: [],
            techs: [],
            tickets: [],
            notifs: [],
            mails: [],
            reassign: []
        };
    }

};

console.log('Capa de datos ITSM preparada');

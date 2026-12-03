const instance = require('../config/instance');

const botBumpData = {
    disboard: {
        id: '302050872383242240',
        cmd: '</bump:947088344167366698>',
        individual: false,
        timeout: 2,
    },
    dzik: {
        id: '1270093920256393248',
        cmd: '</bump:1280622233412440136>',
        individual: true,
        timeout: 3,
    },
    muzes: {
        id: '1374321326206226565',
        cmd: '</bump:1374416752930455552>',
        individual: true,
        timeout: 3,
    },
    ptaszunio: {
        id: instance.clientId,
        cmd: '`/głosuj serwer`',
        individual: true,
        timeout: 3,
    },
};

module.exports = {
    botBumpData,
};

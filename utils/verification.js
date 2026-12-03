const { createCanvas } = require('canvas');

async function generateCaptchaImage() {
    const width = 400;
    const height = 200;
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');

    for (let x = 0; x < width; x += 2) {
        for (let y = 0; y < height; y += 2) {
            const color = Math.random() > 0.5 ? '#0f172a' : '#1e293b';
            ctx.fillStyle = color;
            ctx.fillRect(x, y, 2, 2);
        }
    }

    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let text = '';
    for (let i = 0; i < 6; i++) {
        text += chars[Math.floor(Math.random() * chars.length)];
    }

    ctx.font = 'bold 50px "Arial"';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.save();
    ctx.translate(width / 2, height / 2);

    for (let i = 0; i < text.length; i++) {
        const char = text[i];
        const x = (i - (text.length - 1) / 2) * 45;
        const y = Math.sin(Date.now() / 700 + i) * 10;
        const rotation = (Math.random() - 0.5) * 0.6;
        const opacity = 0.7 + Math.random() * 0.3;

        ctx.save();
        ctx.translate(x, y);
        ctx.rotate(rotation);
        ctx.fillStyle = `rgba(255, 255, 255, ${opacity})`;
        ctx.fillText(char, 0, 0);
        ctx.restore();
    }
    ctx.restore();

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 8; i++) {
        ctx.beginPath();
        ctx.moveTo(0, Math.random() * height);
        ctx.bezierCurveTo(
            width * 0.3, Math.random() * height,
            width * 0.7, Math.random() * height,
            width, Math.random() * height
        );
        ctx.stroke();
    }

    for (let i = 0; i < 250; i++) {
        const size = Math.random() * 2;
        ctx.fillStyle = `rgba(255, 255, 255, ${Math.random() * 0.5})`;
        ctx.fillRect(Math.random() * width, Math.random() * height, size, size);
    }

    const imageData = ctx.getImageData(0, 0, width, height);
    const data = imageData.data;
    const tempCanvas = createCanvas(width, height);
    const tempCtx = tempCanvas.getContext('2d');
    const tempImageData = tempCtx.createImageData(width, height);

    for (let y = 0; y < height; y++) {
        const shift = Math.sin(y / 15) * 5;
        for (let x = 0; x < width; x++) {
            const newX = Math.floor(x + shift);
            if (newX >= 0 && newX < width) {
                const srcIndex = (y * width + x) * 4;
                const destIndex = (y * width + newX) * 4;
                tempImageData.data[destIndex] = data[srcIndex];
                tempImageData.data[destIndex + 1] = data[srcIndex + 1];
                tempImageData.data[destIndex + 2] = data[srcIndex + 2];
                tempImageData.data[destIndex + 3] = data[srcIndex + 3];
            }
        }
    }

    ctx.putImageData(tempImageData, 0, 0);

    return {
        text,
        image: canvas.toBuffer()
    };
}

function generateMathChallenge() {
    const operations = ['+', '-', '*'];
    const op = operations[Math.floor(Math.random() * operations.length)];
    let n1 = Math.floor(Math.random() * 10) + 1;
    let n2 = Math.floor(Math.random() * 10) + 1;

    let answer;
    switch (op) {
        case '+': answer = n1 + n2; break;
        case '-': answer = n1 - n2; break;
        case '*': answer = n1 * n2; break;
    }

    return {
        question: `${n1} ${op} ${n2}`,
        answer,
        difficulty: op === '*' ? 'średnia' : 'łatwa'
    };
}

function generateLogicChallenge() {
    const tasks = [
        { question: "Ile nóg ma pies?", answer: "4" },
        { question: "Co lata?", answer: "ptak" },
        { question: "Jakie jest przeciwieństwo 'zimno'?", answer: "ciepło" },
        { question: "Ile dni ma tydzień?", answer: "7" },
        { question: "Jaki kolor ma trawa?", answer: "zielony" },
        { question: "Ile oczu ma człowiek?", answer: "2" },
        { question: "Ile liter ma alfabet polski?", answer: "32" },
        { question: "Jakie zwierzę daje krowie mleko?", answer: "krowa" },
        { question: "Co jest większe: słoń czy mysz?", answer: "słoń" },
        { question: "Jakie jest przeciwieństwo 'dzień'?", answer: "noc" },
        { question: "Jakiego koloru jest niebo?", answer: "niebieskiego" },
        { question: "Co ma liście?", answer: "drzewo" },
        { question: "Czym jesz zupy?", answer: "łyżką" }
    ];

    return tasks[Math.floor(Math.random() * tasks.length)];
}

module.exports = {
    generateCaptchaImage,
    generateMathChallenge,
    generateLogicChallenge
};

const AudioPlayer = require("./AudioPlayer");

const FADE_MS = 8;

/**
 * @param {number} amplitude
 * @param {Array<[number, number]>} notes Frequency in Hz (0 = silence) and duration in ms
 * @returns {Buffer}
 */
function synthesize(amplitude, notes) {
    return Buffer.concat(notes.map(([frequency, duration]) => {
        const count = Math.round(duration * AudioPlayer.SAMPLE_RATE / 1000);
        const fadeCount = FADE_MS * AudioPlayer.SAMPLE_RATE / 1000;
        const samples = Buffer.alloc(count * 2);

        for (let i = 0; i < count; i++) {
            const envelope = Math.min(1, i / fadeCount, (count - i) / fadeCount);
            const value = Math.sin(2 * Math.PI * frequency * i / AudioPlayer.SAMPLE_RATE);

            samples.writeInt16LE(Math.round(value * envelope * amplitude * 32767), i * 2);
        }

        return samples;
    }));
}

module.exports = {
    LISTENING: () => {
        return synthesize(0.35, [[880, 70], [1320, 90]]);
    },
    ERROR: () => {
        return synthesize(0.4, [[440, 140], [0, 60], [330, 220]]);
    },
    TIMER: () => {
        return synthesize(0.6, [[1047, 140], [0, 60], [1319, 140], [0, 60], [1568, 240], [0, 100]]);
    },
    TEST: () => {
        return synthesize(0.5, [[523, 200], [659, 200], [784, 200], [1047, 400]]);
    }
};

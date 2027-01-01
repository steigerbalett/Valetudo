const fs = require("fs");
const ValetudoUpdaterError = require("./ValetudoUpdaterError");

const ELF_MAGIC = Buffer.from([0x7f, 0x45, 0x4c, 0x46]);
const ELF_MACHINE_OFFSET = 18;
const ELF_MACHINES = Object.freeze({
    "arm": 0x28,
    "arm64": 0xb7
});

const VALETUDO_MARKER = "ValetudoRobot.js";

/**
 * While the code inside the binary is compressed, the names of the files it was built from are not.
 * As each robot implementation has its own file, this allows finding out which ones are supported without executing it
 *
 * @param {number} fd
 * @param {Array<string>} needles
 * @return {Promise<Array<boolean>>}
 */
async function findInFile(fd, needles) {
    const buffers = needles.map(needle => Buffer.from(needle));
    const overlap = Math.max(...buffers.map(buffer => buffer.length)) - 1;
    const found = needles.map(() => false);
    let tail = Buffer.alloc(0);

    for await (const chunk of fs.createReadStream(null, {fd: fd, start: 0, autoClose: false, highWaterMark: 1024 * 1024})) {
        const data = Buffer.concat([tail, chunk]);

        buffers.forEach((buffer, i) => {
            found[i] = found[i] || data.includes(buffer);
        });

        tail = data.subarray(Math.max(0, data.length - overlap));
    }

    return found;
}

module.exports = {
    /**
     * @param {object} options
     * @param {number} options.fd
     * @param {string} options.arch as in process.arch
     * @param {string} options.implementation Name of the robot implementation that is currently in use
     * @return {Promise<void>}
     * @throws {ValetudoUpdaterError}
     */
    check: async (options) => {
        const header = Buffer.alloc(20);
        const headerLength = fs.readSync(options.fd, header, 0, header.length, 0);

        if (headerLength < header.length || !header.subarray(0, 4).equals(ELF_MAGIC)) {
            throw new ValetudoUpdaterError(
                ValetudoUpdaterError.ERROR_TYPE.INVALID_BINARY,
                "The downloaded file is not a program. It has been deleted."
            );
        }

        if (header.readUInt16LE(ELF_MACHINE_OFFSET) !== ELF_MACHINES[options.arch]) {
            throw new ValetudoUpdaterError(
                ValetudoUpdaterError.ERROR_TYPE.INVALID_BINARY,
                "The downloaded file is for a different processor. It has been deleted."
            );
        }

        // Depending on whether the paths are stored as a whole or split into their parts
        const [isValetudo, ...supportsRobot] = await findInFile(options.fd, [
            VALETUDO_MARKER,
            `/${options.implementation}.js`,
            `"${options.implementation}.js`
        ]);

        if (!isValetudo) {
            throw new ValetudoUpdaterError(
                ValetudoUpdaterError.ERROR_TYPE.INVALID_BINARY,
                "The downloaded file is not Valetudo. It has been deleted."
            );
        }

        if (!supportsRobot.includes(true)) {
            throw new ValetudoUpdaterError(
                ValetudoUpdaterError.ERROR_TYPE.INVALID_BINARY,
                "The downloaded version of Valetudo does not support this robot. It has been deleted."
            );
        }
    }
};

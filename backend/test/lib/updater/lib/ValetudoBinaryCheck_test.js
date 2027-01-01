const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { after, describe, it } = require("node:test");

const ValetudoBinaryCheck = require("../../../../lib/updater/lib/ValetudoBinaryCheck");

const AARCH64 = 0xb7;
const ARM = 0x28;

const elf = (machine, content) => {
    const header = Buffer.alloc(64);

    header.write("\x7fELF", 0, "latin1");
    header.writeUInt16LE(machine, 18);

    return Buffer.concat([header, Buffer.from(content)]);
};

describe("ValetudoBinaryCheck", () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "valetudo-binary-check-"));
    const check = async (content, arch = "arm64") => {
        const file = path.join(directory, "valetudo");
        fs.writeFileSync(file, content);
        const fd = fs.openSync(file, "r");

        try {
            await ValetudoBinaryCheck.check({fd: fd, arch: arch, implementation: "SomeValetudoRobot"});
        } finally {
            fs.closeSync(fd);
        }
    };

    after(() => {
        fs.rmSync(directory, {recursive: true});
    });

    it("accepts a fitting one", async () => {
        await check(elf(AARCH64, "\"ValetudoRobot.js\":\"a\",\"SomeValetudoRobot.js\":\"b\""));
        await check(elf(ARM, "/snapshot/core/ValetudoRobot.js /snapshot/robots/SomeValetudoRobot.js"), "arm");
    });

    it("finds names that are split between two chunks", async () => {
        const name = "\"SomeValetudoRobot.js\"";

        for (const offset of [1, 10, name.length - 1]) {
            await check(elf(AARCH64, "x".repeat(1024 * 1024 - 64 - offset) + name));
        }
    });

    it("refuses everything else", async () => {
        const isInvalid = (message) => (e) => e.type === "invalid_binary" && e.message.includes(message);

        await assert.rejects(check(""), isInvalid("not a program"));
        await assert.rejects(check("<html>SomeValetudoRobot.js and some more</html>"), isInvalid("not a program"));
        await assert.rejects(check(elf(ARM, "\"SomeValetudoRobot.js\"")), isInvalid("different processor"));
        await assert.rejects(check(elf(AARCH64, "something else")), isInvalid("not Valetudo"));
        await assert.rejects(check(elf(AARCH64, "\"ValetudoRobot.js\" \"AwesomeValetudoRobot.js\"")), isInvalid("not support this robot"));
    });
});

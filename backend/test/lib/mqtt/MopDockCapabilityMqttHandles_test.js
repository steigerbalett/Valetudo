const assert = require("node:assert/strict");
const test = require("node:test");

const ComponentType = require("../../../lib/mqtt/homeassistant/ComponentType");
const MopDockCleanManualTriggerCapability = require("../../../lib/core/capabilities/MopDockCleanManualTriggerCapability");
const MopDockCleanManualTriggerCapabilityMqttHandle = require("../../../lib/mqtt/capabilities/MopDockCleanManualTriggerCapabilityMqttHandle");
const MopDockDryManualTriggerCapability = require("../../../lib/core/capabilities/MopDockDryManualTriggerCapability");
const MopDockDryManualTriggerCapabilityMqttHandle = require("../../../lib/mqtt/capabilities/MopDockDryManualTriggerCapabilityMqttHandle");

function createHandle(Handle, capability) {
    const hass = {
        identifier: "test_robot",
        objectId: "test_robot"
    };
    const controller = {
        isInitialized: false,
        refresh: async () => undefined,
        withHass: callback => callback(hass)
    };
    const parent = {
        getBaseTopic: () => "valetudo/TestRobot"
    };

    return new Handle({
        parent: parent,
        controller: controller,
        robot: {},
        capability: capability
    });
}

function child(handle, topicName) {
    return handle.children.find(item => item.topicName === topicName);
}

test("mop dock cleaning handle exposes working start and stop buttons", async () => {
    const calls = [];
    const capability = {
        getType: () => MopDockCleanManualTriggerCapability.TYPE,
        startCleaning: async () => calls.push("start"),
        stopCleaning: async () => calls.push("stop")
    };
    const handle = createHandle(MopDockCleanManualTriggerCapabilityMqttHandle, capability);

    await child(handle, "start").setter("PERFORM");
    await child(handle, "stop").setter("PERFORM");

    assert.deepEqual(calls, ["start", "stop"]);
    assert.ok(handle.children.every(item => item.hassComponents[0].componentType === ComponentType.BUTTON));
});

test("mop dock drying handle exposes working start and stop buttons", async () => {
    const calls = [];
    const capability = {
        getType: () => MopDockDryManualTriggerCapability.TYPE,
        startDrying: async () => calls.push("start"),
        stopDrying: async () => calls.push("stop")
    };
    const handle = createHandle(MopDockDryManualTriggerCapabilityMqttHandle, capability);

    await child(handle, "start").setter("PERFORM");
    await child(handle, "stop").setter("PERFORM");

    assert.deepEqual(calls, ["start", "stop"]);
    assert.ok(handle.children.every(item => item.hassComponents[0].componentType === ComponentType.BUTTON));
});

test("core handle mappings include mop dock actions", () => {
    const mappings = require("../../../lib/mqtt/handles/HandleMappings").CAPABILITY_TYPE_TO_HANDLE_MAPPING;

    assert.equal(mappings[MopDockCleanManualTriggerCapability.TYPE], MopDockCleanManualTriggerCapabilityMqttHandle);
    assert.equal(mappings[MopDockDryManualTriggerCapability.TYPE], MopDockDryManualTriggerCapabilityMqttHandle);
});

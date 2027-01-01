const dns = require("dns");
const http = require("http");
const https = require("https");

module.exports = {
    /**
     * For everything that is downloaded from Home Assistant.
     *
     * There, it is common to use a certificate that isn't signed by a known authority, which is why none of them are checked.
     * The URLs are only accepted from Home Assistant using the encrypted connection of the ESPHomeServer.
     *
     * It is also common to use names like homeassistant.local, which the robot can't resolve. Since Home Assistant is
     * already connected, its address is known anyway.
     *
     * @param {() => string|undefined} getHomeAssistantAddress
     * @returns {{httpAgent: import("http").Agent, httpsAgent: import("https").Agent}}
     */
    create: (getHomeAssistantAddress) => {
        /** @type {import("net").LookupFunction} */
        const lookup = (hostname, options, callback) => {
            dns.lookup(hostname, options, (err, address, family) => {
                const homeAssistantAddress = getHomeAssistantAddress();

                if (!err || homeAssistantAddress === undefined) {
                    callback(err, address, family);
                } else {
                    // An address always resolves to itself, but in the format that is expected here
                    dns.lookup(homeAssistantAddress, options, callback);
                }
            });
        };

        // No connection should be kept afterwards
        return {
            httpAgent: new http.Agent({keepAlive: false, lookup: lookup}),
            httpsAgent: new https.Agent({keepAlive: false, lookup: lookup, rejectUnauthorized: false})
        };
    }
};

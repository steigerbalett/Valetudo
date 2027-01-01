import {useCapabilitiesSupported} from "../../CapabilitiesProvider";
import {Capability, useVoiceAssistantStatusQuery} from "../../api";
import React from "react";
import {LinkListMenuItem} from "../../components/list_menu/LinkListMenuItem";
import {MQTTIcon} from "../../components/CustomIcons";
import {
    AccessTime as NTPIcon,
    Mic as VoiceAssistantIcon,
    VpnKey as AuthIcon,
    Wifi as WifiIcon,
    AutoFixHigh as NetworkAdvertisementIcon
} from "@mui/icons-material";
import {ListMenu} from "../../components/list_menu/ListMenu";
import {SpacerListMenuItem} from "../../components/list_menu/SpacerListMenuItem";
import PaperContainer from "../../components/PaperContainer";

const ConnectivityOptions = (): React.ReactElement => {
    const [
        wifiConfigurationCapabilitySupported,
    ] = useCapabilitiesSupported(
        Capability.WifiConfiguration,
    );

    const {data: voiceAssistantStatus} = useVoiceAssistantStatusQuery();
    const voiceAssistantSupported = voiceAssistantStatus?.supported === true;

    const listItems = React.useMemo(() => {
        const items = [];

        if (wifiConfigurationCapabilitySupported) {
            items.push(
                <LinkListMenuItem
                    key="wifiConfiguration"
                    url="/options/connectivity/wifi"
                    primaryLabel="Wi-Fi Connectivity"
                    secondaryLabel="Check connection details and modify the configuration"
                    icon={<WifiIcon/>}
                />
            );

            items.push(<SpacerListMenuItem key={"spacer1"}/>);
        }

        items.push(
            <LinkListMenuItem
                key="mqttConnectivity"
                url="/options/connectivity/mqtt"
                primaryLabel="MQTT Connectivity"
                secondaryLabel="Connect Valetudo to your MQTT Broker"
                icon={<MQTTIcon/>}
            />
        );

        items.push(
            <LinkListMenuItem
                key="ntpConnectivity"
                url="/options/connectivity/ntp"
                primaryLabel="NTP Connectivity"
                secondaryLabel="Configure the integrated Network Time Protocol (NTP) client"
                icon={<NTPIcon/>}
            />
        );

        if (voiceAssistantSupported) {
            items.push(
                <LinkListMenuItem
                    key="voiceAssistant"
                    url="/options/connectivity/voiceassistant"
                    primaryLabel="Voice Assistant"
                    secondaryLabel="Talk to Home Assistant using the microphones and the speaker of the robot"
                    icon={<VoiceAssistantIcon/>}
                />
            );
        }

        items.push(
            <LinkListMenuItem
                key="networkAdvertisementSettings"
                url="/options/connectivity/networkadvertisement"
                primaryLabel="Network Advertisement"
                secondaryLabel="Control Bonjour/mDNS and SSDP/UPnP discoverability"
                icon={<NetworkAdvertisementIcon/>}
            />
        );

        items.push(
            <LinkListMenuItem
                key="authSettings"
                url="/options/connectivity/auth"
                primaryLabel="Auth Settings"
                secondaryLabel="Restrict access to Valetudo"
                icon={<AuthIcon/>}
            />
        );

        return items;
    }, [
        wifiConfigurationCapabilitySupported,
        voiceAssistantSupported
    ]);

    return (
        <PaperContainer>
            <ListMenu
                primaryHeader={"Connectivity Options"}
                secondaryHeader={"Configure how Valetudo and your robot communicate with the outside world"}
                listItems={listItems}
            />
        </PaperContainer>
    );
};

export default ConnectivityOptions;

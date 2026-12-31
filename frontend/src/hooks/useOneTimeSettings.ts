import {create} from "zustand";
import {Capability, useMapSegmentCleaningSettingsQuery} from "../api";
import {useCapabilitiesSupported} from "../CapabilitiesProvider";

const useOneTimeSettingsStore = create<{requested: boolean}>()(() => {
    return {
        requested: false
    };
});

const setRequested = (requested: boolean) => {
    useOneTimeSettingsStore.setState({requested: requested});
};

/**
 * With individual settings for each room, the presets on the home page would have no effect on them.
 * This is about using these presets anyway for just the next cleanup started there
 */
export const useOneTimeSettings = () => {
    const [supported] = useCapabilitiesSupported(Capability.MapSegmentCleaningSettingsControl);
    const {data: roomSettings} = useMapSegmentCleaningSettingsQuery(supported);
    const requested = useOneTimeSettingsStore((state) => {
        return state.requested;
    });
    const available = supported && roomSettings?.enabled === true;

    return {
        available: available,
        active: available && requested,
        inUse: available && roomSettings?.suspended === true,
        setRequested: setRequested
    };
};

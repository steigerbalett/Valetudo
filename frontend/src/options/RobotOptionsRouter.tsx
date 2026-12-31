import {Route} from "react-router";
import {Navigate, Routes} from "react-router-dom";
import React from "react";
import RobotOptions from "../robot/RobotOptions";
import SystemRobotOptions from "../robot/capabilities/SystemRobotOptions";
import MapSegmentCleaningSettingsControl from "../robot/capabilities/MapSegmentCleaningSettingsControl";
import {Capability} from "../api";
import {useCapabilitiesSupported} from "../CapabilitiesProvider";
import Quirks from "../robot/capabilities/Quirks";

const OptionsRouter = (): React.ReactElement => {
    const [mapSegmentCleaningSettingsControlSupported] = useCapabilitiesSupported(Capability.MapSegmentCleaningSettingsControl);

    return (
        <Routes>
            <Route path={""} element={<RobotOptions />} />
            <Route path={"system"} element={<SystemRobotOptions />} />
            <Route path={"quirks"} element={<Quirks />} />
            {
                mapSegmentCleaningSettingsControlSupported &&
                <Route path={"room_settings"} element={<MapSegmentCleaningSettingsControl />} />
            }

            <Route path="*" element={<Navigate to="/" />} />
        </Routes>
    );
};

export default OptionsRouter;

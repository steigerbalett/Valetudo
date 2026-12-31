import {Route} from "react-router";
import {Navigate, Routes} from "react-router-dom";
import React from "react";
import RobotOptions from "../robot/RobotOptions";
import SystemRobotOptions from "../robot/capabilities/SystemRobotOptions";
import FloorDetergentControl from "../robot/capabilities/FloorDetergentControl";
import {Capability} from "../api";
import {useCapabilitiesSupported} from "../CapabilitiesProvider";
import Quirks from "../robot/capabilities/Quirks";

const OptionsRouter = (): React.ReactElement => {
    const [floorDetergentControlSupported] = useCapabilitiesSupported(Capability.FloorDetergentControl);

    return (
        <Routes>
            <Route path={""} element={<RobotOptions />} />
            <Route path={"system"} element={<SystemRobotOptions />} />
            <Route path={"quirks"} element={<Quirks />} />
            {
                floorDetergentControlSupported &&
                <Route path={"floor_detergents"} element={<FloorDetergentControl />} />
            }

            <Route path="*" element={<Navigate to="/" />} />
        </Routes>
    );
};

export default OptionsRouter;
